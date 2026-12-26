#!/usr/bin/env python3
"""Load a Cijene.dev daily ZIP archive into PostgreSQL.

  python import_cijene.py init    --db "postgresql://..."        create the tables
  python import_cijene.py inspect archive.zip                      look at the files (no database)
  python import_cijene.py groups  archive.zip [--chains konzum]    show price groups, check them (no database)
  python import_cijene.py load archive.zip --db "..." [--date 2026-11-23]
        [--cities "Zagreb,Velika Gorica"] [--chains "konzum,kaufland,spar,lidl"]
  python import_cijene.py catch-up --db "..." [--chains ...] [--fallback-days 3] [--max-minutes 100]
        download and load every day missing since the last import, oldest first, up to yesterday

Archive layout (checked against the real 2026-11-23 archive, see its archive-info.txt):
one folder per chain with stores.csv, products.csv, prices.csv; UTF-8, comma-separated.
Archive link: https://api.cijene.dev/v0/archive/YYYY-MM-DD.zip (list: /v0/list).
  stores:   store_id,type,address,city,zipcode          (no store name; type = "mali", "hipermarket"...)
  products: product_id,barcode,name,brand,category,unit,quantity
            barcode is "<chain>:<product_id>" when the chain has no EAN; stored as no EAN.
  prices:   store_id,product_id,price,unit_price,best_price_30,anchor_price,special_price,
            available,special_sale_type,anchor_price_date
The first name in each ALIASES list is the real one; the others are kept for older archives.

How prices are stored (see schema.sql): stores that share prices form a price group; each
product gets one price per group, and only differing or out-of-stock store prices are kept
as store exceptions. Lidl repeats rows (same product, same store, only unit_price differs):
the first row wins, and unit_price alone never makes an exception.
"""
import argparse
import csv
import datetime as dt
import hashlib
import io
import os
import re
import sys
import time
import unicodedata
import zipfile
from collections import Counter, defaultdict

import health_report

ALIASES = {
    "stores": {
        "store_code": ["store_id", "id", "sifra", "code"],
        "type": ["type", "tip", "name", "naziv"],
        "address": ["address", "adresa"],
        "city": ["city", "grad", "mjesto"],
        "zipcode": ["zipcode", "zip", "postcode", "postanski_broj"],
    },
    "products": {
        "item_code": ["product_id", "id", "sku", "sifra"],
        "ean": ["barcode", "ean", "gtin"],
        "name": ["name", "naziv"],
        "brand": ["brand", "marka"],
        "category": ["category", "kategorija"],
        "unit": ["unit", "jedinica"],
        "quantity": ["quantity", "kolicina"],
    },
    "prices": {
        "store_code": ["store_id", "store", "poslovnica"],
        "item_code": ["product_id", "item_id", "sku", "sifra"],
        "price": ["price", "mpc", "cijena"],
        "unit_price": ["unit_price", "cijena_po_jedinici"],
        "special_price": ["special_price", "akcijska_cijena"],
        "anchor_price": ["anchor_price", "sidrena_cijena", "bazna_cijena"],
        "anchor_price_date": ["anchor_price_date"],
        "best_price_30": ["best_price_30", "lowest_price_30", "najniza_cijena_30"],
        "sale_type": ["special_sale_type"],
        "available": ["available"],  # 1, 0 or empty (chain does not say)
    },
}
REQUIRED = {
    "stores": ["store_code"],
    "products": ["item_code", "name"],
    "prices": ["store_code", "item_code", "price"],
}
FILE_KINDS = {"stores.csv": "stores", "products.csv": "products", "prices.csv": "prices"}
AGREE = 0.98        # a store joins a price group if >= 98% of shared products have the same price

# A store's price for one product is a tuple with these fields (strings or None):
FIELDS = ["price", "unit_price", "special_price", "anchor_price", "anchor_price_date",
          "best_price_30", "sale_type", "available"]
P, UNIT, SPECIAL, AVAIL = 0, 1, 2, 7


def clean_header(h):
    return re.sub(r"[^a-z0-9_]", "", (h or "").strip().lower().replace(" ", "_"))


def fold(s):
    """Lowercase and strip diacritics so 'Đurđevac' matches 'durdevac'."""
    s = (s or "").lower().replace("đ", "d")
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def num(v):
    v = (v or "").strip().replace(",", ".")
    try:
        return round(float(v), 2) if v else None
    except ValueError:
        return None


def money(v):
    """Price as a normalised string ('3.10'), so equal prices compare equal."""
    n = num(v)
    return f"{n:.2f}" if n is not None else None


def iso_date(v):
    v = (v or "").strip()
    return v if re.fullmatch(r"\d{4}-\d{2}-\d{2}", v) else None


def availability(v):
    v = (v or "").strip()
    return {"1": True, "0": False}.get(v)  # None = the chain does not say


def detect_encoding(zf, member):
    """The archive says UTF-8; fall back to cp1250 only if the start isn't valid UTF-8."""
    with zf.open(member) as f:
        head = f.read(1 << 16)
    try:
        head.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        if e.start < len(head) - 4:  # a real error, not a character cut at the edge
            return "cp1250"
    return "utf-8-sig"


def read_csv(zf, member):
    """Stream rows; never loads a whole file (konzum/prices.csv is about 200 MB)."""
    enc = detect_encoding(zf, member)
    text = io.TextIOWrapper(zf.open(member), encoding=enc, errors="replace", newline="")
    first = text.readline()
    delim = ";" if first.count(";") > first.count(",") else ","
    header = [clean_header(h) for h in next(csv.reader([first], delimiter=delim), [])]
    return csv.DictReader(text, fieldnames=header, delimiter=delim)


def map_columns(kind, fieldnames):
    mapping = {}
    for target, options in ALIASES[kind].items():
        for option in options:
            if option in fieldnames:
                mapping[target] = option
                break
    missing = [c for c in REQUIRED[kind] if c not in mapping]
    return mapping, missing


def find_files(zf):
    found = defaultdict(dict)  # chain -> kind -> member name
    for name in zf.namelist():
        kind = FILE_KINDS.get(name.rsplit("/", 1)[-1].lower())
        if not kind:
            continue
        parts = name.split("/")
        chain = parts[-2].lower() if len(parts) > 1 else "unknown"
        found[chain][kind] = name
    return found


def quantity(v):
    """Lidl and Kaufland write the same quantity as "0.615" one day and "0,615" the next;
    without this, a third of all products were rewritten every day (measured 19-20 Nov)."""
    v = (v or "").strip()
    return v.replace(",", ".") if re.fullmatch(r"\d+,\d+", v) else v


def real_ean(code):
    """Keep real barcodes only; "konzum:01310113" is the chain's own code, not an EAN."""
    code = (code or "").strip()
    return code if code and ":" not in code else None


def get(row, mapping, key):
    col = mapping.get(key)
    return (row.get(col) or "").strip() if col else ""


# How the app writes a chain's name, by archive folder. Others: folder name, capitalised.
CHAIN_NAMES = {
    "ktc": "KTC", "ntl": "NTL", "dm": "dm", "ina": "INA", "zabac": "Žabac", "stanic": "Stanić",
    "gavranovic": "Gavranović", "trgovina-krk": "Trgovina Krk", "djelo_vodice": "Djelo Vodice",
    "jadranka_trgovina": "Jadranka trgovina", "mueller": "Müller", "muller": "Müller",
    "inovine": "iNovine", "petcentar": "Pet Centar", "zoocity": "Zoo City",
}


def chain_name(folder):
    return CHAIN_NAMES.get(folder) or re.sub(r"[-_]+", " ", folder).title()


def split_list(text):
    return [fold(t.strip()) for t in (text or "").split(",") if t.strip()]


def chain_wanted(chain, wanted):
    """Is this archive folder one of the wanted chains? By full name ("trgovina krk" for the
    folder "trgovina-krk") or one whole word of it ("krk"); "ina" is not "trgovina"."""
    words = re.split(r"[^a-z0-9]+", fold(chain))
    return not wanted or any(t in words or re.sub(r"[^a-z0-9]", "", t) == "".join(words)
                             for t in wanted)


def city_wanted(city, wanted):
    return not wanted or any(t in fold(city) for t in wanted)


# ---------------------------------------------------------------- reading prices

def read_store_prices(zf, member, mapping, store_ok, item_ok=None):
    """{store_code: {item_code: price tuple}}. First row per store+product wins.
    Identical tuples are shared in memory (Konzum has 5 million rows)."""
    out = defaultdict(dict)
    pool = {}
    dupes = 0
    for r in read_csv(zf, member):
        sc, ic = get(r, mapping, "store_code"), get(r, mapping, "item_code")
        if not store_ok(sc) or (item_ok and not item_ok(ic)):
            continue
        price = money(get(r, mapping, "price"))
        if price is None or float(price) <= 0:
            continue
        prices = out[sc]
        if ic in prices:
            dupes += 1
            continue
        t = (price, money(get(r, mapping, "unit_price")), money(get(r, mapping, "special_price")),
             money(get(r, mapping, "anchor_price")), iso_date(get(r, mapping, "anchor_price_date")),
             money(get(r, mapping, "best_price_30")), get(r, mapping, "sale_type") or None,
             availability(get(r, mapping, "available")))
        prices[ic] = pool.setdefault(t, t)
    return out, dupes


# ---------------------------------------------------------------- price groups (no database)

def same_price(t):
    """What must match for two stores to count as 'same price': price and special price."""
    return (t[P], t[SPECIAL])


def compare_key(t):
    """Everything except unit_price (noisy in Lidl's files) and availability."""
    return t[:UNIT] + t[UNIT + 1:AVAIL]


def reference(store_prices, members):
    """Most common (price, special price) per product among the member stores."""
    count = defaultdict(Counter)
    for s in members:
        for i, t in store_prices[s].items():
            count[i][same_price(t)] += 1
    return {i: c.most_common(1)[0][0] for i, c in count.items()}


def agrees(prices, ref):
    shared = [i for i in prices if i in ref]
    if not shared:
        return False
    return sum(ref[i] == same_price(prices[i]) for i in shared) / len(shared) >= AGREE


def assign_groups(store_prices, previous):
    """Put each store in a price group. Keeps yesterday's group when it still fits,
    so group ids stay stable. previous: {store_code: group key}. Returns {store_code: key};
    new groups get keys ("new", n)."""
    assigned, loose = {}, []
    by_group = defaultdict(list)
    for s in store_prices:
        if previous.get(s) is not None:
            by_group[previous[s]].append(s)
        else:
            loose.append(s)
    refs = {}
    for g, members in by_group.items():
        ref = reference(store_prices, members)
        for s in members:
            if agrees(store_prices[s], ref):
                assigned[s] = g
            else:
                loose.append(s)
        kept = [s for s in members if assigned.get(s) == g]
        if kept:
            refs[g] = reference(store_prices, kept)
    sizes = Counter(assigned.values())
    new_n = 0
    for s in sorted(loose, key=lambda s: -len(store_prices[s])):  # big stores first
        prices = store_prices[s]
        for g in sorted(refs, key=lambda g: -sizes[g]):
            if agrees(prices, refs[g]):
                assigned[s] = g
                for i, t in prices.items():
                    refs[g].setdefault(i, same_price(t))
                break
        else:
            g = ("new", new_n)
            new_n += 1
            assigned[s] = g
            refs[g] = {i: same_price(t) for i, t in prices.items()}
        sizes[assigned[s]] += 1
    return assigned


def group_prices_and_exceptions(store_prices, assigned, usual=None, absent=None):
    """Returns ({group: {item: tuple}}, {(store, item): tuple}). The usual price of a product in
    a group is the one most of its stores have.

    usual: {group: {item: tuple}} as stored now; it wins a tie, so it does not flip back and forth.
    absent: {group: number of its stores that are not in this archive}. Those stores read the
    group's prices, so when a tenth of a group or more is missing (29 Nov 2026: the archive had
    1 of Kaufland's 53 stores) the usual price only changes when most of the group's stores are
    here and none of them has it any more."""
    usual, absent = usual or {}, absent or {}
    members = defaultdict(list)
    for s, g in assigned.items():
        members[g].append(s)
    group_prices, exceptions = {}, {}
    for g, stores in members.items():
        count = defaultdict(Counter)
        sample = {}
        for s in stores:
            for i, t in store_prices[s].items():
                k = compare_key(t)
                count[i][k] += 1
                sample.setdefault((i, k), t)
        gp, was = {}, usual.get(g, {})
        away = absent.get(g, 0)
        partial, mostly_away = away * 9 >= len(stores), away >= len(stores)
        for i, c in count.items():
            (top, n), = c.most_common(1)
            t = sample[(i, top)]
            old = was.get(i)
            if old is not None and compare_key(old) != top:
                have_old = c[compare_key(old)]
                if have_old == n or mostly_away or partial and have_old:
                    t = sample.get((i, compare_key(old)), old)
            gp[i] = t[:AVAIL] + (None,)
        group_prices[g] = gp
        for s in stores:
            for i, t in store_prices[s].items():
                # Out of stock is kept in stores.sold_out, not here (10 Dec 2026:
                # 3.8 of Plodine's 6.2 million prices were "out of stock" rows).
                if compare_key(t) != compare_key(gp[i]):
                    exceptions[(s, i)] = t[:AVAIL] + (None,)
    return group_prices, exceptions


def unavailable(store_prices):
    """{store_code: set of item codes listed but out of stock}."""
    return {s: {i for i, t in items.items() if t[AVAIL] is False} for s, items in store_prices.items()}


def variants(exc):
    """Store prices that differ from their group, one entry per product and price:
    {(item, what compare_key() compares): [the price tuple, [its stores]]}."""
    out = {}
    for (s, i), t in exc.items():
        out.setdefault((i, compare_key(t)), [t, []])[1].append(s)
    return out


def stored_rows(gp, exc):
    """Database rows for these prices. A store on a variant's list takes 4 bytes, about a
    thirtieth of a row."""
    return sum(len(v) for v in gp.values()) + len({(i, compare_key(t)) for (_, i), t in exc.items()}) + len(exc) // 30


def choose_arrangement(store_prices, assigned, previous=None, usual=None, absent=None):
    """Price groups work well when many stores share one price list (Konzum, Lidl), badly when
    every store differs a bit (Plodine: 151 groups of one store, 6.2 million rows). Try a few
    arrangements and keep the one that stores the fewest rows: the groups as found, all stores
    in one group (usual price per product + store differences), the big groups kept and the
    small ones (under 5 or 20 stores) put together, or yesterday's groups left as they are.
    Returns (assigned, gp, exceptions).

    previous: {store_code: group id in the database, or None}. Group ids must stay the same from
    day to day, because price history hangs on them: a new id writes every price of the group
    to history again and cuts the price chart. In a mixed group hardly any store agrees with the
    usual prices, so assign_groups() takes it apart every day; that is why the leftover group
    gets back the id its stores had, and a group with a new id counts its rows twice (current
    prices + history), so it is only made when it really saves space.
    usual, absent: see group_prices_and_exceptions()."""
    previous = {s: g for s, g in (previous or {}).items() if g is not None and s in assigned}
    size = Counter(assigned.values())

    def merged(k):
        big = {g for g, n in size.items() if n >= k}
        rest = [s for s, g in assigned.items() if g not in big]
        olds = Counter(previous[s] for s in rest if s in previous)
        key = next((g for g, _ in olds.most_common() if g not in big), ("rest", 0))
        return {s: (g if g in big else key) for s, g in assigned.items()}

    options = [{s: previous.get(s, g) for s, g in assigned.items()}] if previous else []
    options.append(assigned)
    if len(size) > 1:
        options += [merged(10 ** 9), merged(5), merged(20)]
    best = best_cost = None
    seen = []
    for a in options:
        if a in seen:
            continue
        seen.append(a)
        gp, exc = group_prices_and_exceptions(store_prices, a, usual, absent)
        cost = stored_rows(gp, exc)
        if previous:
            cost += sum(len(prices) for g, prices in gp.items() if isinstance(g, tuple))
            if a is not options[0]:
                cost *= 1.1   # change yesterday's groups only for a real gain, not back and forth
        if best is None or cost < best_cost:
            best, best_cost = (a, gp, exc), cost
    assert best is not None
    return best


def rebuild(store_code, item, assigned, group_prices, exceptions, unavail):
    """The store's price as the database view would give it back (for checks)."""
    t = exceptions.get((store_code, item))
    t = t if t is not None else group_prices[assigned[store_code]][item]
    return t[:AVAIL] + (False if item in unavail[store_code] else None,)


def group_label(chain, n, stores, types):
    common = ", ".join(f"{k} {v}" for k, v in Counter(types[s] for s in stores).most_common(2))
    return f"{chain} group {n}: {len(stores)} stores ({common})"


def check_groups(zf, cities, chains):
    """Work out groups for each chain and prove nothing is lost: every store price
    rebuilt from group price + exceptions must equal the original (except unit_price)."""
    for chain, parts in sorted(find_files(zf).items()):
        if not chain_wanted(chain, chains) or set(parts) != set(FILE_KINDS.values()):
            continue
        sm, _ = map_columns("stores", read_csv(zf, parts["stores"]).fieldnames)
        types, keep = {}, set()
        for r in read_csv(zf, parts["stores"]):
            code = get(r, sm, "store_code")
            if code and city_wanted(get(r, sm, "city"), cities):
                keep.add(code)
                types[code] = get(r, sm, "type") or "?"
        pm, _ = map_columns("prices", read_csv(zf, parts["prices"]).fieldnames)
        sp, dupes = read_store_prices(zf, parts["prices"], pm, keep.__contains__)
        assigned, gp, exc = choose_arrangement(sp, assign_groups(sp, {}))
        unav = unavailable(sp)
        rows = sum(len(v) for v in sp.values())
        bad = 0
        for s, items in sp.items():
            for i, t in items.items():
                back = rebuild(s, i, assigned, gp, exc, unav)
                if compare_key(back) != compare_key(t) or (back[AVAIL] is False) != (t[AVAIL] is False):
                    bad += 1
        stored = sum(len(v) for v in gp.values()) + len(variants(exc))
        print(f"\n=== {chain}: {len(sp)} stores, {rows:,} store prices ({dupes:,} repeated rows ignored)")
        members = defaultdict(list)
        for s, g in assigned.items():
            members[g].append(s)
        for n, (g, stores) in enumerate(sorted(members.items(), key=lambda x: -len(x[1])), 1):
            print("  ", group_label(chain, n, stores, types))
        print(f"   group prices: {sum(len(v) for v in gp.values()):,}; store prices that differ: "
              f"{len(exc):,}, kept as {len(variants(exc)):,} price variants")
        print(f"   out of stock (kept as a list per store): {sum(len(v) for v in unav.values()):,}")
        print(f"   rows to store: {stored:,} instead of {rows:,} ({stored / max(rows, 1):.1%})")
        print(f"   check, prices rebuilt wrongly: {bad}")


# ---------------------------------------------------------------- inspect

def inspect(zip_path):
    zf = zipfile.ZipFile(zip_path)
    files = find_files(zf)
    if not files:
        print("No stores.csv / products.csv / prices.csv found. Files in the archive:")
        for n in zf.namelist()[:30]:
            print("  ", n)
        return
    for chain, parts in sorted(files.items()):
        print(f"\n=== {chain} ===")
        for kind, member in sorted(parts.items()):
            reader = read_csv(zf, member)
            mapping, missing = map_columns(kind, reader.fieldnames)
            print(f"{kind}: columns = {reader.fieldnames}")
            print(f"   detected = {mapping}")
            if missing:
                print(f"   MISSING required: {missing}  -> add the real column name to ALIASES")
            for i, row in enumerate(reader):
                if i >= 2:
                    break
                print("   sample:", dict(row))


# ---------------------------------------------------------------- database

def init_db(db_url, again=False, tries=20):
    """Create or update the tables. Changing a table locks out everyone who reads it, so this is
    skipped when nothing in the table definitions changed since last time, never waits longer than
    3 seconds for a lock (readers would queue behind it), and tries again when a reader is in the way."""
    import psycopg

    schema = os.path.join(os.path.dirname(os.path.abspath(__file__)), "schema.sql")
    with open(schema, encoding="utf-8") as f:
        sql = f.read()
    mark = hashlib.sha256((sql + health_report.TABLES_SQL).encode()).hexdigest()
    for left in range(tries - 1, -1, -1):
        try:
            with psycopg.connect(db_url, prepare_threshold=None) as conn:
                known = conn.execute("SELECT to_regclass('schema_mark') IS NOT NULL").fetchone()[0]
                if known and not again and conn.execute("SELECT mark FROM schema_mark").fetchone() == (mark,):
                    print("tables ready (nothing changed)")
                    return
                conn.execute("SET LOCAL lock_timeout = '3s'")
                conn.execute(sql)
                health_report.ensure_tables(conn)
                conn.execute("CREATE TABLE IF NOT EXISTS schema_mark (one boolean PRIMARY KEY DEFAULT true CHECK (one), mark text NOT NULL)")
                conn.execute("INSERT INTO schema_mark (mark) VALUES (%s) ON CONFLICT (one) DO UPDATE SET mark = EXCLUDED.mark", (mark,))
            print("tables ready")
            return
        except (psycopg.errors.LockNotAvailable, psycopg.errors.DeadlockDetected) as e:
            if not left:
                raise
            print(f"someone is reading the tables ({type(e).__name__}), trying again in 5 seconds")
            time.sleep(5)


LIST_URL = "https://api.cijene.dev/v0/list"
URL_TEMPLATE = "https://api.cijene.dev/v0/archive/{date}.zip"
USER_AGENT = "cijene-import (GitHub Actions; one daily price import)"


def newest_seen(cur, chain):
    cur.execute("SELECT max(last_seen) FROM stores WHERE chain_code = %s", (chain,))
    return cur.fetchone()[0]


def chain_maps(zf, parts):
    """Column mappings for one chain folder, or (None, reason) when it cannot be loaded."""
    if set(parts) != set(FILE_KINDS.values()):
        return None, f"needs stores, products and prices (has {sorted(parts)})"
    maps = {}
    for kind, member in parts.items():
        maps[kind], missing = map_columns(kind, read_csv(zf, member).fieldnames)
        if missing:
            return None, f"{kind} is missing {missing} (run inspect)"
    return maps, None


def load_one(conn, zf, chain, parts, date, cities):
    """Load one chain folder, but never older prices over newer ones. Returns its numbers."""
    maps, bad = chain_maps(zf, parts)
    if bad:
        print(f"skip {chain}: {bad}")
        return {"status": "skipped", "chain": chain, "note": bad}
    with conn.cursor() as cur:
        seen = newest_seen(cur, chain)
        if seen and seen.isoformat() > date:
            print(f"skip {chain}: the database already has its prices of {seen}, newer than {date}")
            return {"status": "older", "chain": chain, "source_date": seen.isoformat()}
        t0 = time.time()
        res = load_chain(cur, zf, chain, parts, maps, date, cities)
    conn.commit()
    print(f"{chain}: done")
    res.update(chain=chain, source_date=date, status="loaded", seconds=int(time.time() - t0))
    return res


def load(zip_path, date, db_url, cities, chains, fallback_days=0, list_url=LIST_URL):
    """Load an archive. Chains asked for in `chains` but missing from it are taken from the
    newest of the `fallback_days` earlier archives that has them, with that archive's date.
    Records the run and returns the list of health problems (empty = all good)."""
    import psycopg  # imported here so `inspect` works without it

    t_start = time.time()
    zf = zipfile.ZipFile(zip_path)
    files = {c: p for c, p in find_files(zf).items() if chain_wanted(c, chains)}
    wanted = chains or sorted(fold(c) for c in files)  # without --chains: every folder
    results = {}
    with psycopg.connect(db_url, prepare_threshold=None) as conn:
        health_report.ensure_tables(conn)
        conn.commit()
        for chain, parts in sorted(files.items()):
            res = load_one(conn, zf, chain, parts, date, cities)
            for w in wanted:
                if chain_wanted(chain, [w]):
                    results[w] = res
        # Chains are sometimes missing from a day's archive (e.g. no Konzum on 2026-11-21 and -22).
        missing = [w for w in wanted if w not in results]
        for w in missing:
            print(f"WARNING: {w} is not in the archive of {date}")
        if missing and fallback_days:
            fill_from_earlier(conn, date, cities, missing, results, fallback_days, list_url)
        for w in wanted:
            if w not in results:
                print(f"WARNING: {w} is in none of the recent archives; its stores keep their last prices")
        return health_report.record_and_check(conn, date, ",".join(cities), wanted, results,
                                              time.time() - t_start, fallback_days)


def fill_from_earlier(conn, date, cities, missing, results, days, list_url):
    """For each missing chain, use the newest of the `days` earlier archives that has it.
    Only that chain's files are read, with HTTP range requests (no full download)."""
    try:
        available = {a["date"]: a for a in http_json(list_url)["archives"]}
    except Exception as e:  # the list is only needed for the fallback: say so and go on
        print(f"WARNING: could not read the archive list {list_url}: {e}")
        return
    day = dt.date.fromisoformat(date)
    with conn.cursor() as cur:
        cur.execute("SELECT chain_code, max(last_seen) FROM stores GROUP BY 1")
        seen_by_chain = {c: s for c, s in cur.fetchall() if s}
    for back in range(1, days + 1):
        d = (day - dt.timedelta(days=back)).isoformat()
        for w in missing:
            if w in results:
                continue
            seen = [(c, s) for c, s in seen_by_chain.items() if chain_wanted(c, [w])]
            if seen and max(s for _, s in seen).isoformat() >= d:
                # The database already has this chain's prices from day d or newer, so
                # d and anything older would only put older prices over newer ones.
                chain, newest = max(seen, key=lambda x: x[1])
                print(f"fallback: {w} already has prices from {newest}; nothing newer to take")
                results[w] = {"status": "stale", "chain": chain, "source_date": newest.isoformat()}
        todo = [w for w in missing if w not in results]
        if not todo:
            return
        if d not in available:
            print(f"fallback: there is no archive for {d}")
            continue
        url = available[d]["url"]
        print(f"fallback: looking for {', '.join(todo)} in {url}")
        remote = RemoteFile(url, available[d].get("size"))
        rzf = zipfile.ZipFile(remote)
        found = find_files(rzf)
        for w in todo:
            for chain, parts in sorted(found.items()):
                if chain_wanted(chain, [w]):
                    res = load_one(conn, rzf, chain, parts, d, cities)
                    if res["status"] == "loaded":
                        res["status"] = "fallback"
                        print(f"fallback: {w} loaded from the archive of {d}")
                    results[w] = res
                    break
            else:
                print(f"fallback: {w} is not in the archive of {d} either")
        print(f"fallback: read {remote.fetched / 1e6:.0f} MB of the {remote.size / 1e6:.0f} MB "
              f"archive in {remote.requests} requests")


# ---------------------------------------------------------------- reading archives over HTTP

def http_json(url):
    import json
    import urllib.request

    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


class RemoteFile(io.RawIOBase):
    """A ZIP file on a web server, read in large pieces with HTTP range requests (the
    Cijene.dev server allows them), so one chain's files can be read without
    downloading the whole 200 MB archive. One request at a time; a few pieces are cached."""
    BLOCK = 8 << 20

    def __init__(self, url, size=None):
        import urllib.request

        self.url, self.pos, self.cache, self.requests, self.fetched = url, 0, {}, 0, 0
        if not size:
            req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=60) as r:
                size = int(r.headers["Content-Length"])
        self.size = size

    def _get(self, start, end):
        import urllib.request

        for attempt in range(4):
            try:
                req = urllib.request.Request(self.url, headers={
                    "User-Agent": USER_AGENT, "Range": f"bytes={start}-{end}"})
                with urllib.request.urlopen(req, timeout=120) as r:
                    if r.status != 206:
                        raise OSError(f"the server ignored the range request (HTTP {r.status})")
                    data = r.read()
                if len(data) != end - start + 1:
                    raise OSError(f"got {len(data)} bytes instead of {end - start + 1}")
                self.requests += 1
                self.fetched += len(data)
                return data
            except OSError as e:
                if attempt == 3:
                    raise
                print(f"   range request failed ({e}); retrying")
                time.sleep(5 * (attempt + 1))

    def _block(self, n):
        if n not in self.cache:
            if len(self.cache) >= 4:
                self.cache.pop(next(iter(self.cache)))
            start = n * self.BLOCK
            self.cache[n] = self._get(start, min(start + self.BLOCK, self.size) - 1)
        return self.cache[n]

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=0):
        self.pos = {0: offset, 1: self.pos + offset, 2: self.size + offset}[whence]
        return self.pos

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.size - self.pos
        n = max(0, min(n, self.size - self.pos))
        out = bytearray()
        while n > 0:
            b = self._block(self.pos // self.BLOCK)
            piece = b[self.pos % self.BLOCK:self.pos % self.BLOCK + n]
            if not piece:
                break
            out += piece
            self.pos += len(piece)
            n -= len(piece)
        return bytes(out)

    def readinto(self, buf):
        data = self.read(len(buf))
        buf[:len(data)] = data
        return len(data)


def money_db(v):
    return f"{v:.2f}" if v is not None else None


def load_chain(cur, zf, chain, parts, maps, date, cities):
    cur.execute("""INSERT INTO chains(code, name) VALUES (%s, %s)
                   ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
                   WHERE chains.name IS DISTINCT FROM EXCLUDED.name""", (chain, chain_name(chain)))

    # Stores
    m = maps["stores"]
    if cities and "city" not in m:
        print(f"skip {chain}: no city column detected, so --cities cannot be applied (run inspect)")
        return {"stores": 0, "note": "no city column"}
    rows, stores = 0, {}
    for r in read_csv(zf, parts["stores"]):
        rows += 1
        code = get(r, m, "store_code")
        if code and city_wanted(get(r, m, "city"), cities):
            stores[code] = (chain, code, get(r, m, "type"), get(r, m, "address"),
                            get(r, m, "city"), get(r, m, "zipcode"))
    print(f"{chain}: keeping {len(stores)} of {rows} stores")
    if not stores:
        return {"stores": 0, "price_rows": 0}
    cur.executemany(
        """INSERT INTO stores(chain_code, store_code, type, address, city, zipcode)
           VALUES (%s,%s,%s,%s,%s,%s)
           ON CONFLICT (chain_code, store_code) DO UPDATE SET
             type=EXCLUDED.type, address=EXCLUDED.address,
             city=EXCLUDED.city, zipcode=EXCLUDED.zipcode
           WHERE (stores.type, stores.address, stores.city, stores.zipcode) IS DISTINCT FROM
                 (EXCLUDED.type, EXCLUDED.address, EXCLUDED.city, EXCLUDED.zipcode)""",
        list(stores.values()),
    )
    cur.execute("""SELECT store_code, id, price_group_id, last_seen >= %s::date - 7
                   FROM stores WHERE chain_code = %s""", (date, chain))
    store_id, previous, recent = {}, {}, set()
    for code, sid, gid, seen_lately in cur.fetchall():
        store_id[code] = sid
        previous[code] = gid
        if seen_lately:       # not a store that closed for good
            recent.add(code)

    # Products
    m = maps["products"]
    items = [
        (chain, get(r, m, "item_code"), real_ean(get(r, m, "ean")), get(r, m, "name"),
         fold(get(r, m, "name")), get(r, m, "brand"), get(r, m, "category"),
         get(r, m, "unit"), quantity(get(r, m, "quantity")))
        for r in read_csv(zf, parts["products"]) if get(r, m, "item_code") and get(r, m, "name")
    ]
    cur.executemany(
        """INSERT INTO chain_items(chain_code, item_code, ean, name, search_name,
                                   brand, category, unit, quantity)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (chain_code, item_code) DO UPDATE SET
             ean=EXCLUDED.ean, name=EXCLUDED.name, search_name=EXCLUDED.search_name,
             brand=EXCLUDED.brand, category=EXCLUDED.category,
             unit=EXCLUDED.unit, quantity=EXCLUDED.quantity
           WHERE (chain_items.ean, chain_items.name, chain_items.brand, chain_items.category,
                  chain_items.unit, chain_items.quantity) IS DISTINCT FROM
                 (EXCLUDED.ean, EXCLUDED.name, EXCLUDED.brand, EXCLUDED.category,
                  EXCLUDED.unit, EXCLUDED.quantity)""",
        items,
    )
    cur.execute("""UPDATE chain_items c SET pos = n.pos
                   FROM (SELECT id, (SELECT coalesce(max(pos), -1) FROM chain_items WHERE chain_code = %s)
                                    + row_number() OVER (ORDER BY id) AS pos
                         FROM chain_items WHERE chain_code = %s AND pos IS NULL) n
                   WHERE c.id = n.id""", (chain, chain))
    item_id, pos = {}, {}
    for code, i, p in fetch_packed(
            cur, "SELECT item_code, id, pos FROM chain_items WHERE chain_code = %s", (chain,)):
        item_id[code], pos[code] = int(i), int(p)

    # Prices, groups, exceptions (worked out in memory)
    sp, dupes = read_store_prices(zf, parts["prices"], maps["prices"],
                                  stores.__contains__, item_id.__contains__)
    rows = sum(len(v) for v in sp.values())
    print(f"{chain}: {rows:,} store prices read ({dupes:,} repeated rows ignored)")
    if not sp:
        return {"stores": len(stores), "price_rows": 0}
    # Group prices as stored now. Stores of this chain that are NOT in this archive (some days
    # hold only part of a chain, e.g. 53 of Lidl's 116 stores on 2026-11-22) keep reading them.
    old_gp = {(int(r[0]), int(r[1])): tuple(r[2:]) for r in fetch_packed(
        cur, f"""SELECT g.group_id, g.item_id, {PRICE_COLS} FROM group_prices g
                 JOIN price_groups p ON p.id = g.group_id WHERE p.chain_code = %s""", (chain,))}
    code_of = {v: k for k, v in item_id.items()}
    usual = defaultdict(dict)
    for (g, i), t in old_gp.items():
        usual[g][code_of[i]] = t
    absent = Counter(g for s, g in previous.items() if g is not None and s not in sp and s in recent)
    previous = {s: previous.get(s) for s in sp}
    assigned, gp, exc = choose_arrangement(sp, assign_groups(sp, previous), previous, usual, absent)
    unav = unavailable(sp)

    members = defaultdict(list)
    for s, g in assigned.items():
        members[g].append(s)
    gid = {}
    for n, (g, codes) in enumerate(sorted(members.items(), key=lambda x: -len(x[1])), 1):
        label = group_label(chain, n, codes, {c: stores[c][2] or "?" for c in codes})
        if isinstance(g, tuple):  # a new group
            cur.execute("""INSERT INTO price_groups(chain_code, label, store_count, updated)
                           VALUES (%s,%s,%s,%s) RETURNING id""", (chain, label, len(codes), date))
            gid[g] = cur.fetchone()[0]
        else:
            cur.execute("UPDATE price_groups SET label=%s, store_count=%s, updated=%s WHERE id=%s",
                        (label, len(codes), date, g))
            gid[g] = g
    # Stores that are not in this archive keep their last prices, so the groups they
    # belong to must keep every product price they still need.
    loaded_ids = [store_id[s] for s in sp]
    cur.execute("""SELECT DISTINCT price_group_id FROM stores WHERE chain_code = %s
                   AND price_group_id IS NOT NULL AND NOT (id = ANY(%s))""", (chain, loaded_ids))
    still_used = {r[0] for r in cur.fetchall()}
    # A group without stores ends today: `updated` keeps that day, and the price chart stops there.
    in_use = set(gid.values()) | still_used
    cur.execute("""UPDATE price_groups SET store_count = 0, updated = %s
                   WHERE chain_code = %s AND NOT (id = ANY(%s)) AND store_count IS DISTINCT FROM 0""",
                (date, chain, list(in_use)))

    # Compare with what is in the database now. Only changed rows are written, because
    # rewriting everything daily leaves dead rows behind (the test database grew from
    # 235 to 348 MB on day 2 when every row was replaced).
    new_gp = {(gid[g], item_id[i]): t[:AVAIL] for g, prices in gp.items() for i, t in prices.items()}

    # History. Cijene.dev sometimes corrects a day's archive after we loaded it; loading
    # that day again then replaces the day's history row instead of failing on a duplicate.
    gp_rows = []
    for k, t in new_gp.items():
        o = old_gp.get(k)
        if o is None or (o[P], o[SPECIAL]) != (t[P], t[SPECIAL]):
            gp_rows.append((k[0], k[1], date, t[P], t[SPECIAL]))
    keep_gp = dict(new_gp)
    for k, t in old_gp.items():
        if k[0] in still_used and k not in keep_gp:
            keep_gp[k] = t  # still listed by a store missing from this archive
    # No store of the group lists the product any more: an empty price ends it in the price chart.
    ended = [k + (date, None, None) for k in old_gp if k[0] in in_use and k not in keep_gp]
    gp_rows += ended
    write_history(cur, "price_history", ["group_id", "item_id", "valid_from"],
                  ["price", "special_price"], gp_rows)
    print(f"{chain}: {len(gp_rows):,} group price changes written to history"
          + (f" ({len(ended):,} products no longer listed)" if ended else ""))

    # Current prices: write only the differences
    g_del, g_up = apply_changes(cur, "group_prices", ["group_id", "item_id"], PRICE_LIST, old_gp, keep_gp)
    var = {(item_id[i], k): (t[:AVAIL], sorted(store_id[s] for s in codes))
           for (i, k), (t, codes) in variants(exc).items()}
    v_del, v_up, n_var = write_variants(cur, chain, list(var.items()), loaded_ids)
    print(f"{chain}: group prices {g_up:,} written, {g_del:,} removed; "
          f"price variants {v_up:,} written, {v_del:,} removed")

    # Only a fingerprint of each product list is read back: Neon's free plan has 5 GB a month
    # for data sent out.
    cur.execute("""SELECT id, price_group_id, md5(listed), md5(sold_out)
                   FROM stores WHERE id = ANY(%s)""", (loaded_ids,))
    old_store = {r[0]: r[1:] for r in cur.fetchall()}
    updates = []
    for s in sp:
        new = (gid[assigned[s]], to_bits(pos[i] for i in sp[s]), to_bits(pos[i] for i in unav[s]))
        if old_store.get(store_id[s]) != (new[0], fingerprint(new[1]), fingerprint(new[2])):
            updates.append(new + (store_id[s],))
    cur.executemany("""UPDATE stores SET price_group_id=%s, listed=%s, sold_out=%s
                       WHERE id=%s""", updates)
    cur.execute("""UPDATE stores SET last_seen = %s WHERE id = ANY(%s)
                   AND last_seen IS DISTINCT FROM %s::date""", (date, loaded_ids, date))
    n_range = write_ranges(cur, chain, date)
    print(f"{chain}: {len(members)} price groups, {len(new_gp):,} group prices, {n_var:,} price "
          f"variants for {len(exc):,} store prices that differ (instead of {rows:,} rows); "
          f"{len(updates)} stores changed group or product list")
    return {"stores": len(sp), "price_rows": rows, "price_groups": len(members),
            "group_prices": len(new_gp), "store_exceptions": len(exc),
            "history_rows": len(gp_rows) + n_range, "stores_rewritten": len(updates)}


PRICE_LIST = ["price", "unit_price", "special_price", "anchor_price", "anchor_price_date",
              "best_price_30", "sale_type"]
PRICE_COLS = ", ".join(PRICE_LIST)


def to_bits(places):
    """A list of places (chain_items.pos) as bits, the way get_bit() counts them; None = empty."""
    places = list(places)
    if not places:
        return None
    bits = bytearray(max(places) // 8 + 1)
    for p in places:
        bits[p >> 3] |= 1 << (p & 7)
    return bytes(bits)


def fingerprint(bits):
    """Same as md5(bits) in the database."""
    return None if bits is None else hashlib.md5(bits).hexdigest()


def fetch_packed(cur, query, params=(), pack=2000):
    """The rows of a query as tuples of text (None for NULL), sent as a few long strings.
    Row by row, PostgreSQL adds about 50 bytes to every price row; Neon counts all bytes sent."""
    cur.execute(f"SELECT * FROM ({query}) q LIMIT 0", params)
    names = [f"c{n}" for n in range(len(cur.description))]
    row = ", ".join(f"coalesce(replace(translate({c}::text, chr(30) || chr(31), ''), '\\', '\\\\'), '\\N')" for c in names)
    cur.execute(f"""SELECT string_agg(concat_ws(chr(31), {row}), chr(30))
                    FROM (SELECT *, row_number() OVER () / {int(pack)} AS pack
                          FROM ({query}) q({", ".join(names)})) p GROUP BY pack""", params)
    for (text,) in cur:
        for line in text.split("\x1e"):
            yield tuple(None if v == "\\N" else v.replace("\\\\", "\\") for v in line.split("\x1f"))


def write_variants(cur, chain, var, loaded_ids):
    """Make price_variants hold these store prices for the chain. var: [((item id, _), (price
    tuple, [store ids]))]. The new list goes up and the database compares (data sent to Neon is
    free, data read from it is not). Stores that are not in this archive keep their prices.
    Returns (rows removed, rows added, rows now)."""
    cols = "item_id, store_ids, " + PRICE_COLS
    cur.execute("CREATE TEMP TABLE stage_variants (LIKE price_variants) ON COMMIT DROP")
    with cur.copy(f"COPY stage_variants ({cols}) FROM STDIN") as cp:
        for (item, _), (t, stores) in var:
            cp.write_row((item, "{" + ",".join(map(str, stores)) + "}") + t)
    mine = "v.item_id IN (SELECT id FROM chain_items WHERE chain_code = %s)"
    cur.execute(f"""INSERT INTO stage_variants ({cols})
                    SELECT v.item_id, x.ids, {PRICE_COLS} FROM price_variants v
                    CROSS JOIN LATERAL (SELECT array_agg(s ORDER BY s) AS ids
                                        FROM unnest(v.store_ids) s WHERE s <> ALL(%s::int[])) x
                    WHERE x.ids IS NOT NULL AND {mine}""", (loaded_ids, chain))
    new = "stage_variants"
    if cur.rowcount:      # the same price from stores that are here and stores that are not
        cur.execute(f"""CREATE TEMP TABLE all_variants ON COMMIT DROP AS
                        SELECT item_id, array_agg(s ORDER BY s) AS store_ids, {PRICE_COLS}
                        FROM stage_variants, unnest(store_ids) s GROUP BY item_id, {PRICE_COLS}""")
        new = "all_variants"
    cur.execute(f"ANALYZE {new}")
    same = " AND ".join(["n.item_id = v.item_id", "n.store_ids = v.store_ids"]
                        + [f"n.{c} IS NOT DISTINCT FROM v.{c}" for c in PRICE_LIST])
    cur.execute(f"DELETE FROM price_variants v WHERE {mine} AND NOT EXISTS (SELECT 1 FROM {new} n WHERE {same})",
                (chain,))
    removed = cur.rowcount
    cur.execute(f"""INSERT INTO price_variants ({cols}) SELECT {cols} FROM {new} n
                    WHERE NOT EXISTS (SELECT 1 FROM price_variants v WHERE {same})""")
    added = cur.rowcount
    if removed + added > 1000:
        cur.execute("ANALYZE price_variants")   # so that searches find the fast way at once
    cur.execute(f"SELECT count(*) FROM {new}")
    total = cur.fetchone()[0]
    cur.execute("DROP TABLE stage_variants" + (", all_variants" if new == "all_variants" else ""))
    return removed, added, total


def write_ranges(cur, chain, date):
    """Record where single stores are cheaper or dearer than every price group of the chain (the
    price chart shows a chain's lowest and highest price). Only changes are written; loading a
    day again replaces that day's rows. Returns the number of rows written."""
    cur.execute("UPDATE chains SET ranges_since = %s WHERE code = %s AND ranges_since IS NULL", (date, chain))
    cur.execute("""DELETE FROM price_range_history WHERE valid_from = %s
                   AND item_id IN (SELECT id FROM chain_items WHERE chain_code = %s)""", (date, chain))
    cur.execute("""
        WITH items AS (SELECT id FROM chain_items WHERE chain_code = %(c)s),
        v AS (SELECT item_id, min(coalesce(special_price, price)) AS lo, max(coalesce(special_price, price)) AS hi
              FROM price_variants WHERE item_id IN (SELECT id FROM items) GROUP BY 1),
        g AS (SELECT p.item_id, min(coalesce(p.special_price, p.price)) AS lo, max(coalesce(p.special_price, p.price)) AS hi
              FROM group_prices p JOIN price_groups pg ON pg.id = p.group_id
              WHERE pg.chain_code = %(c)s AND pg.store_count > 0 GROUP BY 1),
        now AS (SELECT v.item_id, least(v.lo, g.lo) AS low, greatest(v.hi, g.hi) AS high
                FROM v LEFT JOIN g USING (item_id) WHERE g.lo IS NULL OR v.lo < g.lo OR v.hi > g.hi),
        last AS (SELECT DISTINCT ON (item_id) item_id, low, high FROM price_range_history
                 WHERE item_id IN (SELECT id FROM items) AND valid_from < %(d)s
                 ORDER BY item_id, valid_from DESC)
        INSERT INTO price_range_history (item_id, valid_from, low, high)
        SELECT item_id, %(d)s, now.low, now.high FROM now FULL JOIN last USING (item_id)
        WHERE (now.low, now.high) IS DISTINCT FROM (last.low, last.high)""", {"c": chain, "d": date})
    return cur.rowcount


def write_history(cur, table, keys, cols, rows):
    """Add history rows; a row for the same key and day replaces the earlier one."""
    if not rows:
        return
    allcols = ", ".join(keys + cols)
    cur.execute(f"CREATE TEMP TABLE hist_{table} (LIKE {table}) ON COMMIT DROP")
    with cur.copy(f"COPY hist_{table} ({allcols}) FROM STDIN") as cp:
        for r in rows:
            cp.write_row(r)
    sets = ", ".join(f"{c} = EXCLUDED.{c}" for c in cols)
    cur.execute(f"""INSERT INTO {table} ({allcols}) SELECT {allcols} FROM hist_{table}
                    ON CONFLICT ({", ".join(keys)}) DO UPDATE SET {sets}""")


def apply_changes(cur, table, keys, cols, old, new):
    """Make `table` hold `new` for these keys: delete the keys that are gone, upsert changed rows."""
    removed = list(old.keys() - new.keys())
    changed = [(k, v) for k, v in new.items() if old.get(k) != v]
    if removed:
        cur.execute(f"CREATE TEMP TABLE gone_{table} (a int, b int) ON COMMIT DROP")
        with cur.copy(f"COPY gone_{table} FROM STDIN") as cp:
            for k in removed:
                cp.write_row(k)
        cur.execute(f"""DELETE FROM {table} t USING gone_{table} g
                        WHERE t.{keys[0]} = g.a AND t.{keys[1]} = g.b""")
    if changed:
        allcols = ", ".join(keys + cols)
        cur.execute(f"CREATE TEMP TABLE stage_{table} (LIKE {table}) ON COMMIT DROP")
        with cur.copy(f"COPY stage_{table} ({allcols}) FROM STDIN") as cp:
            for k, v in changed:
                cp.write_row(k + v)
        sets = ", ".join(f"{c} = EXCLUDED.{c}" for c in cols)
        cur.execute(f"""INSERT INTO {table} ({allcols}) SELECT {allcols} FROM stage_{table}
                        ON CONFLICT ({", ".join(keys)}) DO UPDATE SET {sets}""")
    return len(removed), len(changed)


# ---------------------------------------------------------------- catching up missed days

def days_to_load(newest, until):
    """The archive days to load, oldest first. newest: the newest day in the database (or None).
    Always ends with `until`, so running twice on one day picks up a corrected archive."""
    first = min(newest + dt.timedelta(days=1), until) if newest else until
    return [first + dt.timedelta(days=n) for n in range((until - first).days + 1)]


def download(url, path):
    """Save url to path. False when the server does not have it (404)."""
    import shutil
    import urllib.error
    import urllib.request

    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=120) as r, open(path, "wb") as f:
                size = r.headers.get("Content-Length")
                shutil.copyfileobj(r, f, 1 << 20)
            if size and os.path.getsize(path) != int(size):
                raise OSError(f"got {os.path.getsize(path)} of {size} bytes")
            return True
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return False
            if attempt == 3:
                raise
            print(f"   download failed ({e}); retrying")
        except OSError as e:
            if attempt == 3:
                raise
            print(f"   download failed ({e}); retrying")
        time.sleep(5 * (attempt + 1))


def catch_up(until, db_url, cities, chains, fallback_days=0, list_url=LIST_URL,
             url_template=URL_TEMPLATE, max_minutes=None):
    """Load every day that is not in the database yet, oldest first, up to `until`. Order
    matters: older prices never go over newer ones, so a day skipped now could not be added
    to the price history later. One archive is on the disk at a time. After max_minutes no new
    day is started; the next run goes on from there. Returns the health problems of the last
    day loaded (problems of the days before it are only printed)."""
    import tempfile

    import psycopg

    t0 = time.time()
    with psycopg.connect(db_url, prepare_threshold=None) as conn, conn.cursor() as cur:
        cur.execute("SELECT chain_code, max(last_seen) FROM stores GROUP BY 1")
        seen = [d for c, d in cur.fetchall() if d and chain_wanted(c, chains)]
    days = days_to_load(max(seen) if seen else None, dt.date.fromisoformat(until))
    if len(days) > 1:
        print(f"{len(days)} days to load: {days[0]} to {days[-1]}")
    try:
        urls = {a["date"]: a["url"] for a in http_json(list_url)["archives"]}
    except Exception as e:
        print(f"WARNING: could not read the archive list {list_url}: {e}; using the usual links")
        urls = None
    problems, loaded = [], []
    for n, day in enumerate(days):
        d = day.isoformat()
        if loaded and max_minutes and time.time() - t0 > max_minutes * 60:
            print(f"::warning title=Catching up::Loaded up to {loaded[-1]}; "
                  f"{len(days) - n} more days wait for the next run")
            break
        if urls is not None and d not in urls:
            print(f"there is no archive for {d}")
            continue
        url = urls[d] if urls is not None else url_template.replace("{date}", d)
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, f"{d}.zip")
            print(f"\n=== {d}: {url}")
            if not download(url, path):
                print(f"there is no archive for {d}")
                continue
            problems = load(path, d, db_url, cities, chains, fallback_days, list_url)
        loaded.append(d)
        if any(p.startswith("database is") for p in problems):
            print("stopping: the database is too big")
            break
    if not loaded:
        # As before: when yesterday's archive is not there yet, the day before must be loaded.
        print("nothing new to load")
        if not seen or max(seen) < days[-1] - dt.timedelta(days=1):
            return [f"none of the archives from {days[0]} to {days[-1]} could be loaded"]
    elif len(loaded) > 1:
        print(f"\ncaught up: {len(loaded)} days loaded, {loaded[0]} to {loaded[-1]}")
    return problems


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("command", choices=["init", "inspect", "groups", "load", "catch-up"])
    ap.add_argument("archive", nargs="?")
    ap.add_argument("--db", default=os.environ.get("DATABASE_URL"))
    ap.add_argument("--date", help="archive date YYYY-MM-DD (default: from file name, else today)")
    ap.add_argument("--cities", default="", help='only stores in these cities, e.g. "Zagreb,Velika Gorica"')
    ap.add_argument("--chains", default="", help='only these chain folders, e.g. "konzum,kaufland,spar,lidl"')
    ap.add_argument("--fallback-days", type=int, default=0,
                    help="take chains missing from the archive from up to this many earlier archives")
    ap.add_argument("--list-url", default=LIST_URL, help="list of archives (for --fallback-days and catch-up)")
    ap.add_argument("--url-template", default=URL_TEMPLATE, help="catch-up: links, if the list cannot be read")
    ap.add_argument("--again", action="store_true", help="init: go through the table definitions even if nothing changed")
    ap.add_argument("--max-minutes", type=float, help="catch-up: start no new day after this long")
    a = ap.parse_args()
    if a.command in ("inspect", "groups"):
        if not a.archive:
            sys.exit("Give the archive file")
        if a.command == "inspect":
            return inspect(a.archive)
        return check_groups(zipfile.ZipFile(a.archive), split_list(a.cities), split_list(a.chains))
    if not a.db:
        sys.exit("Give --db or set DATABASE_URL")
    if a.command == "init":
        return init_db(a.db, a.again)
    if a.command == "catch-up":
        yesterday = dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=1)
        return finish(catch_up(a.date or yesterday.isoformat(), a.db, split_list(a.cities),
                               split_list(a.chains), a.fallback_days, a.list_url,
                               a.url_template, a.max_minutes))
    if not a.archive:
        sys.exit("Give the archive file")
    found = re.search(r"\d{4}-\d{2}-\d{2}", os.path.basename(a.archive))
    date = a.date or (found.group(0) if found else dt.date.today().isoformat())
    finish(load(a.archive, date, a.db, split_list(a.cities), split_list(a.chains),
                a.fallback_days, a.list_url))


def finish(problems):
    if problems:
        print("\nHEALTH CHECK FAILED. The prices that loaded fine are kept. Problems:")
        for p in problems:
            print("  -", p)
        sys.exit(3)


if __name__ == "__main__":
    main()
