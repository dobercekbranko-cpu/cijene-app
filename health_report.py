#!/usr/bin/env python3
"""Watch the daily import: record each run, compare it with the previous one, report sizes.

  python health_report.py runs  [--last 10]      the latest runs, one line per chain
  python health_report.py stats                  table sizes, dead rows, writes per table
  python health_report.py maintain [--full-stores] [--auto]   weekly clean-up
All read DATABASE_URL.

import_cijene.py calls record_and_check() at the end of every `load`. A run FAILS (exit
code 3, so GitHub sends an e-mail) when:
  * a wanted chain has over 20 % fewer stores or prices than usual for the third load in a row
    (chains often leave half of their files out for a day; the stores keep their last prices, so
    one such day is only a note), or
  * three or more chains fall like that on the same day (then the fault is likely ours), or
  * a wanted chain is in none of the archives of the last few days (it "disappeared"), or
  * the database is larger than 950 MB (writing stops at 1 GB on Neon's free plan).
Data that loaded fine stays loaded: each chain is committed on its own before the check.
"""
import argparse
import os
import sys

DROP_LIMIT = 0.20     # a fall: a chain has over 20 % fewer stores or prices than usual
DROP_LOADS = 3        # fail when a chain has been down for this many loads in a row
DROP_CHAINS = 3       # or when this many chains fall on one day
USUAL_LOADS = 10      # "usual" = the most in this many loads
# Fail above this; Neon free plan: 1 GB per project. SIZE_ALARM_MB lets the test job try it.
SIZE_LIMIT_MB = float(os.environ.get("SIZE_ALARM_MB") or 950)
# The Sunday clean-up writes the big tables anew from this size on. A table needs its own size
# as free space for that (the biggest about 250 MB), so it cannot wait for the alarm.
COMPACT_FROM_MB = 800
ROOM_MB = 990         # never let such a rewrite pass this size

# Our own tables (schema.sql belongs to another part of the project; safe to run many times).
TABLES_SQL = """
CREATE TABLE IF NOT EXISTS import_runs (
  id            serial PRIMARY KEY,
  started       timestamptz NOT NULL DEFAULT now(),
  archive_date  date NOT NULL,          -- the archive the job was asked to load
  cities        text NOT NULL DEFAULT '',
  db_mb         numeric(8,1),           -- database size after the run
  seconds       int,
  ok            boolean,
  problems      text                    -- why the run failed, one per line
);
CREATE TABLE IF NOT EXISTS import_run_chains (
  run_id            int NOT NULL REFERENCES import_runs(id) ON DELETE CASCADE,
  chain             text NOT NULL,      -- as asked for in CHAINS, e.g. 'konzum'
  status            text NOT NULL,      -- loaded / fallback / stale / missing / older / skipped
  source_date       date,               -- archive the prices came from
  stores            int,
  price_rows        int,                -- store prices in the archive (before grouping)
  price_groups      int,
  group_prices      int,
  store_exceptions  int,
  history_rows      int,                -- rows added to the two history tables
  stores_rewritten  int,                -- stores whose product list or group changed
  seconds           int,
  note              text,
  PRIMARY KEY (run_id, chain)
);
"""

STATUS_WORDS = {
    "loaded": "loaded",
    "fallback": "loaded from an earlier archive",
    "stale": "not in this archive; already have its newest earlier prices",
    "missing": "MISSING from every recent archive",
    "older": "skipped: the database already has newer prices",
    "skipped": "skipped (files incomplete)",
}


def ensure_tables(conn):
    conn.execute(TABLES_SQL)


def db_mb(cur):
    cur.execute("SELECT pg_database_size(current_database())")
    return cur.fetchone()[0] / 1e6


def pct(new, old):
    if not old:
        return ""
    return f" ({(new - old) / old:+.0%})"


def fall(now, before):
    """now = (stores, prices) of this load, before = the same of the earlier loads, newest first.
    -> (what fell, for how many loads in a row, this one included), or (None, 0)."""
    usual = [max(b[i] or 0 for b in before) for i in (0, 1)]

    def down(x):
        return [i for i in (0, 1) if usual[i] and (x[i] or 0) < usual[i] * (1 - DROP_LIMIT)]
    if not down(now):
        return None, 0
    loads = 1
    for b in before:
        if not down(b):
            break
        loads += 1
    text = " and ".join(f"{now[i] or 0:,} {('stores', 'store prices')[i]} instead of {usual[i]:,} "
                        f"({((now[i] or 0) - usual[i]) / usual[i]:+.0%})" for i in down(now))
    return text, loads


def record_and_check(conn, archive_date, cities, wanted, results, seconds, fallback_days):
    """results: {wanted chain: dict(status, chain, source_date, stores, price_rows, ...)}.
    Records the run, prints a summary (also to the GitHub job summary) and returns the
    list of problems (empty = healthy)."""
    ensure_tables(conn)
    cur = conn.cursor()
    size = db_mb(cur)
    problems, warnings, fallen = [], [], []
    for w in wanted:
        r = results.get(w) or {"status": "missing"}
        cur.execute(
            # one row a day (its last load): a file loaded twice is not two days of falling
            """SELECT stores, price_rows, source_date FROM (
                 SELECT DISTINCT ON (c.source_date) c.stores, c.price_rows, c.source_date FROM import_run_chains c
                 JOIN import_runs r ON r.id = c.run_id
                 WHERE c.chain = %s AND c.status IN ('loaded', 'fallback') AND c.stores > 0
                   AND r.cities = %s AND c.source_date < %s
                 ORDER BY c.source_date DESC, r.id DESC) d
               ORDER BY source_date DESC LIMIT %s""", (w, cities, r.get("source_date") or archive_date, USUAL_LOADS))
        before = cur.fetchall()          # newest first
        prev = before[0] if before else None
        st = r["status"]
        if st in ("loaded", "fallback") and prev:
            text, loads = fall((r["stores"], r["price_rows"]), before)
            if text:
                fallen.append((f"{w}: {text}", loads))
        if st == "missing":
            cur.execute("SELECT max(last_seen) FROM stores WHERE chain_code = %s", (r.get("chain") or w,))
            last = cur.fetchone()[0]
            where = (f"nor in the {fallback_days} days before" if fallback_days
                     else "(earlier archives were not tried)")
            problems.append(f"{w}: not in the archive of {archive_date} {where}; "
                            f"its stores still show prices from {last or 'never'}")
        if st == "fallback":
            warnings.append(f"{w}: not in the archive of {archive_date}; "
                            f"loaded from the archive of {r['source_date']}")
        if st == "stale":
            warnings.append(f"{w}: not in the archive of {archive_date}; its prices are from "
                            f"{r['source_date']} (newest available, already loaded)")
        if st == "older":
            warnings.append(f"{w}: archive {archive_date} is older than the prices in the database "
                            f"({r['source_date']}); nothing written")
        if st == "skipped":
            problems.append(f"{w}: files incomplete in the archive ({r.get('note')})")
        r["prev"] = prev
    today = [t for t, loads in fallen if loads == 1]
    for text, loads in fallen:
        if loads >= DROP_LOADS:
            problems.append(f"{text}, for {loads} loads in a row")
        elif loads == 1 and len(today) >= DROP_CHAINS:
            problems.append(f"{text} ({len(today)} chains fell on the same day)")
        else:
            warnings.append(f"{text}; the missing stores keep their last prices")
    if size > SIZE_LIMIT_MB:
        problems.append(f"database is {size:.0f} MB, above the {SIZE_LIMIT_MB} MB alarm "
                        f"(Neon free plan stops at 1 GB)")

    cur.execute("""INSERT INTO import_runs(archive_date, cities, db_mb, seconds, ok, problems)
                   VALUES (%s,%s,%s,%s,%s,%s) RETURNING id""",
                (archive_date, cities, round(size, 1), int(seconds), not problems,
                 "\n".join(problems) or None))
    run_id = cur.fetchone()[0]
    for w in wanted:
        r = results.get(w) or {"status": "missing"}
        cur.execute(
            """INSERT INTO import_run_chains(run_id, chain, status, source_date, stores, price_rows,
                 price_groups, group_prices, store_exceptions, history_rows, stores_rewritten,
                 seconds, note) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            (run_id, w, r["status"], r.get("source_date"), r.get("stores"), r.get("price_rows"),
             r.get("price_groups"), r.get("group_prices"), r.get("store_exceptions"),
             r.get("history_rows"), r.get("stores_rewritten"), r.get("seconds"), r.get("note")))
    conn.commit()

    # Summary, in words first, then a table.
    head = (f"Import of the {archive_date} archive: "
            + ("everything looks normal." if not problems else f"{len(problems)} PROBLEM(S)."))
    md = [f"## {head}", "",
          f"Database size: **{size:.0f} MB** of the 1 GB free plan (alarm at {SIZE_LIMIT_MB} MB). "
          f"Run time {int(seconds) // 60} min {int(seconds) % 60} s.", ""]
    if problems:
        md += ["### Problems (the job is marked as failed)"] + [f"- {p}" for p in problems] + [""]
    if warnings:
        md += ["### Notes"] + [f"- {p}" for p in warnings] + [""]
    md += ["| Chain | Status | Prices from | Stores | Store prices | Groups | History rows |",
           "|---|---|---|---|---|---|---|"]
    print("\n" + head)
    print(f"database size: {size:.0f} MB (alarm at {SIZE_LIMIT_MB} MB; Neon free plan: 1 GB)")
    for w in wanted:
        r = results.get(w) or {"status": "missing"}
        prev = r.get("prev")
        stores = r.get("stores")
        rows = r.get("price_rows")
        s_txt = f"{stores:,}{pct(stores, prev and prev[0])}" if stores is not None else "-"
        p_txt = f"{rows:,}{pct(rows, prev and prev[1])}" if rows is not None else "-"
        hist = r.get("history_rows")
        md.append(f"| {w} | {STATUS_WORDS.get(r['status'], r['status'])} | {r.get('source_date') or '-'} "
                  f"| {s_txt} | {p_txt} | {r.get('price_groups') or '-'} "
                  f"| {hist if hist is not None else '-'} |")
        print(f"  {w}: {STATUS_WORDS.get(r['status'], r['status'])}; prices from "
              f"{r.get('source_date') or '-'}; stores {s_txt}; store prices {p_txt}")
    for p in warnings:
        print("  note:", p)
    for p in problems:
        print("  PROBLEM:", p)
        if os.environ.get("GITHUB_ACTIONS"):
            print(f"::error title=Import health check::{p}")  # shown at the top of the run page
    out = os.environ.get("GITHUB_STEP_SUMMARY")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write("\n".join(md) + "\n")
    return problems


# ---------------------------------------------------------------- maintenance commands

def show_runs(conn, last):
    ensure_tables(conn)
    runs = conn.execute("""SELECT id, started, archive_date, db_mb, ok, problems FROM import_runs
                           ORDER BY id DESC LIMIT %s""", (last,)).fetchall()
    for rid, started, date, size, ok, problems in reversed(runs):
        print(f"run {rid}, {started:%Y-%m-%d %H:%M} UTC, archive {date}: "
              f"{'ok' if ok else 'FAILED'}, database {size} MB")
        for chain, status, src, stores, rows, hist in conn.execute(
                """SELECT chain, status, source_date, stores, price_rows, history_rows
                   FROM import_run_chains WHERE run_id = %s ORDER BY chain""", (rid,)):
            print(f"   {chain}: {status}, prices from {src}, {stores} stores, {rows} store prices, "
                  f"{hist} history rows")
        for p in (problems or "").splitlines():
            print("   PROBLEM:", p)


def stats(conn):
    """Where the space goes, and how many rows each table had written and left dead."""
    print("table: total = table + toast + indexes | live rows, dead rows | "
          "inserted, updated (HOT), deleted since stats reset | last autovacuum")
    for r in conn.execute(
            """SELECT c.relname, pg_total_relation_size(c.oid), pg_relation_size(c.oid),
                      coalesce(pg_total_relation_size(c.reltoastrelid), 0), pg_indexes_size(c.oid),
                      s.n_live_tup, s.n_dead_tup, s.n_tup_ins, s.n_tup_upd, s.n_tup_hot_upd,
                      s.n_tup_del, s.last_autovacuum
               FROM pg_class c JOIN pg_stat_user_tables s ON s.relid = c.oid
               WHERE c.relkind = 'r' AND s.schemaname = 'public'
               ORDER BY 2 DESC"""):
        name, tot, heap, toast, idx, live, dead, ins, upd, hot, dele, av = r
        mb = lambda b: f"{b / 1e6:.1f}"
        av_txt = f"{av:%Y-%m-%d %H:%M}" if av else "never"
        print(f"  {name}: {mb(tot)} MB = {mb(heap)} + {mb(toast)} + {mb(idx)} | "
              f"{live:,} live, {dead:,} dead | {ins:,} ins, {upd:,} upd ({hot:,} HOT), {dele:,} del | "
              f"{av_txt}")
    row = conn.execute("""SELECT count(*), sum(bit_count(listed)), sum(pg_column_size(listed)),
                                 coalesce(sum(pg_column_size(sold_out)), 0)
                          FROM stores WHERE listed IS NOT NULL""").fetchone()
    if row[0]:
        print(f"  product lists: {row[0]} stores, {row[1]:,} products listed, "
              f"{row[2] / 1e6:.1f} MB; out of stock {row[3] / 1e6:.1f} MB")
    print(f"database: {db_mb(conn.cursor()):.0f} MB")


# Tables the daily import rewrites; VACUUM makes their dead rows reusable and refreshes
# the planner's numbers. Plain VACUUM does not lock out readers.
CHURN_TABLES = ["stores", "chain_items", "group_prices", "price_variants",
                "price_history", "price_range_history", "price_groups"]


def drop_old_lists(conn):
    """The product lists were arrays before 23 Dec 2026; schema.sql turned them into bits and
    compared them. Only when every list has its bits are the arrays removed."""
    old = conn.execute("""SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                          AND table_name = 'stores' AND column_name = 'item_ids'""").fetchone()
    if not old:
        return
    missing = conn.execute("""SELECT count(*) FROM stores
                              WHERE cardinality(item_ids) > 0 AND listed IS NULL""").fetchone()[0]
    if missing:
        return print(f"older product lists kept: {missing} stores have no new list yet")
    conn.execute("ALTER TABLE stores DROP COLUMN item_ids, DROP COLUMN IF EXISTS unavailable_ids")
    print("older product lists removed; every store has its new list")


HISTORY_COLUMNS = "item_id, valid_from, price, special_price, available"


def pack_old_history(conn):
    """Store prices from before 22 Dec 2026 (store_exception_history, no longer written to) kept
    one row per store. The same facts with one row per price and the list of its stores take a
    fraction of the space. Nothing is lost: the old rows are compared with the new ones in both
    directions, and only when they are identical does a view of the same name take their place."""
    import psycopg
    from psycopg import sql

    kind = conn.execute("SELECT relkind::text FROM pg_class WHERE oid = to_regclass('store_exception_history')").fetchone()
    if not kind or kind[0] != "r":
        return
    with conn.transaction():
        conn.execute("LOCK TABLE store_exception_history IN SHARE MODE")
        old = conn.execute("SELECT count(*) FROM store_exception_history").fetchone()[0]
        if not old:
            return
        conn.execute(f"""CREATE TABLE exception_history_packed AS
            SELECT {HISTORY_COLUMNS}, array_agg(store_id ORDER BY store_id) AS store_ids
            FROM store_exception_history GROUP BY {HISTORY_COLUMNS} ORDER BY item_id, valid_from""")
        conn.execute("CREATE INDEX exception_history_packed_ix ON exception_history_packed (item_id)")
        conn.execute(f"""CREATE VIEW history_again AS
            SELECT u.store_id, {HISTORY_COLUMNS}
            FROM exception_history_packed h CROSS JOIN LATERAL unnest(h.store_ids) AS u(store_id)""")
        new = conn.execute("SELECT count(*) FROM history_again").fetchone()[0]
        differ = conn.execute(f"""SELECT count(*) FROM (
            (SELECT store_id, {HISTORY_COLUMNS} FROM store_exception_history EXCEPT ALL
             SELECT store_id, {HISTORY_COLUMNS} FROM history_again) UNION ALL
            (SELECT store_id, {HISTORY_COLUMNS} FROM history_again EXCEPT ALL
             SELECT store_id, {HISTORY_COLUMNS} FROM store_exception_history)) d""").fetchone()[0]
        if new != old or differ:
            print(f"older store prices left as they are: {old:,} rows, {new:,} after packing, {differ:,} differ")
            raise psycopg.Rollback()
        # Whoever may read the old table may read the view that takes its place.
        for (role,) in conn.execute("""SELECT DISTINCT grantee FROM information_schema.role_table_grants
                                       WHERE table_name = 'store_exception_history' AND table_schema = 'public'
                                         AND privilege_type = 'SELECT' AND grantee <> current_user""").fetchall():
            conn.execute(sql.SQL("GRANT SELECT ON history_again TO {}").format(
                sql.SQL("PUBLIC") if role == "PUBLIC" else sql.Identifier(role)))
        conn.execute("DROP TABLE store_exception_history")
        conn.execute("ALTER VIEW history_again RENAME TO store_exception_history")
    conn.execute("VACUUM (ANALYZE) exception_history_packed")
    rows = conn.execute("SELECT count(*) FROM exception_history_packed").fetchone()[0]
    print(f"older store prices packed: {old:,} rows are now {rows:,}, every price compared and the same")


def maintain(db_url, full_stores, compact=False, auto=False):
    import psycopg

    with psycopg.connect(db_url, prepare_threshold=None, autocommit=True) as conn:
        before = db_mb(conn.cursor())
        for t in CHURN_TABLES:
            conn.execute(f"VACUUM (ANALYZE) {t}")
        if compact:
            drop_old_lists(conn)
            pack_old_history(conn)
        sizes = {t: b / 1e6 for t, b in conn.execute(
            """SELECT relname, pg_total_relation_size(oid) FROM pg_class
               WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace""")}
        if auto and before > COMPACT_FROM_MB:
            compact = True
        if full_stores:
            # stores is small (one row per store) but its product lists are rewritten daily;
            # VACUUM FULL gives that space back. It locks the table for a few seconds.
            conn.execute("VACUUM FULL stores")
        if compact:
            # Writes the big tables anew without the holes that daily changes leave; nothing is
            # lost. Each table is locked while that runs (seconds), and stands twice on the disk
            # until it is done: the small ones first, and none that would not fit.
            for t in sorted((t for t in CHURN_TABLES + ["products"] if t != "stores"), key=sizes.get):
                size = db_mb(conn.cursor())
                if size + sizes[t] > ROOM_MB:
                    print(f"{t} left as it is: writing its {sizes[t]:.0f} MB anew does not fit beside {size:.0f} MB")
                    continue
                conn.execute(f"VACUUM (FULL, ANALYZE) {t}")
        after = db_mb(conn.cursor())
        print(f"maintenance done: database {before:.0f} MB -> {after:.0f} MB")
        stats(conn)
        out = os.environ.get("GITHUB_STEP_SUMMARY")
        if out:
            with open(out, "a", encoding="utf-8") as f:
                f.write(f"## Weekly maintenance\n\nDatabase {before:.0f} MB before, "
                        f"{after:.0f} MB after.\n")
        if after > SIZE_LIMIT_MB:
            sys.exit(f"Database is {after:.0f} MB, above the {SIZE_LIMIT_MB} MB alarm "
                     f"(Neon free plan stops at 1 GB)")


def main():
    import psycopg

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("command", choices=["runs", "stats", "maintain"])
    ap.add_argument("--last", type=int, default=10)
    ap.add_argument("--full-stores", action="store_true")
    ap.add_argument("--compact", action="store_true", help="also rewrite the big tables to give unused space back")
    ap.add_argument("--auto", action="store_true", help=f"do that when the database is over {COMPACT_FROM_MB} MB")
    a = ap.parse_args()
    db = os.environ.get("DATABASE_URL") or sys.exit("Set DATABASE_URL")
    if a.command == "maintain":
        return maintain(db, a.full_stores, a.compact, a.auto)
    with psycopg.connect(db, prepare_threshold=None) as conn:
        if a.command == "runs":
            show_runs(conn, a.last)
        else:
            stats(conn)


if __name__ == "__main__":
    main()
