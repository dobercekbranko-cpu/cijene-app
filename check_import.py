#!/usr/bin/env python3
"""Check the database against the archive it was loaded from.

  python check_import.py archive.zip [--chains "konzum,lidl"] [--sample 3000]   (reads DATABASE_URL)

For a random sample of store prices in the archive, asks the database (view store_prices)
for the same store and product and reports any difference. Also checks that each store
lists the same number of products as in the archive, and prints table sizes.
Exits with an error if anything differs, so a GitHub job fails loudly.
"""
import argparse
import os
import random
import sys
import zipfile

import import_cijene as ic


def main():
    import psycopg

    ap = argparse.ArgumentParser()
    ap.add_argument("archive")
    ap.add_argument("--chains", default="")
    ap.add_argument("--cities", default="")
    ap.add_argument("--sample", type=int, default=3000)
    a = ap.parse_args()
    zf = zipfile.ZipFile(a.archive)
    chains, cities = ic.split_list(a.chains), ic.split_list(a.cities)
    problems = 0
    with psycopg.connect(os.environ["DATABASE_URL"], prepare_threshold=None) as conn:
        for chain, parts in sorted(ic.find_files(zf).items()):
            if not ic.chain_wanted(chain, chains) or set(parts) != set(ic.FILE_KINDS.values()):
                continue
            sm, _ = ic.map_columns("stores", ic.read_csv(zf, parts["stores"]).fieldnames)
            keep = {ic.get(r, sm, "store_code") for r in ic.read_csv(zf, parts["stores"])
                    if ic.city_wanted(ic.get(r, sm, "city"), cities)}
            pm, _ = ic.map_columns("prices", ic.read_csv(zf, parts["prices"]).fieldnames)
            sp, _ = ic.read_store_prices(zf, parts["prices"], pm, keep.__contains__)

            counts = dict(conn.execute(
                """SELECT store_code, coalesce(bit_count(listed), 0) FROM stores
                   WHERE chain_code = %s""", (chain,)).fetchall())
            wrong_counts = [s for s in sp if counts.get(s) != len(sp[s])]

            store_id = dict(conn.execute("SELECT store_code, id FROM stores WHERE chain_code = %s", (chain,)))
            item_id = dict(conn.execute("SELECT item_code, id FROM chain_items WHERE chain_code = %s", (chain,)))
            pairs = [(s, i) for s, items in sp.items() for i in items]
            random.seed(1)
            sample = random.sample(pairs, min(a.sample, len(pairs)))
            wrong = 0
            for s, i in sample:
                row = conn.execute(
                    """SELECT v.price, v.special_price, v.anchor_price, v.available
                       FROM store_prices v WHERE v.store_id = %s AND v.item_id = %s""",
                    (store_id.get(s), item_id.get(i))).fetchone()
                t = sp[s][i]
                want = (t[ic.P], t[ic.SPECIAL], t[3], t[ic.AVAIL] is not False)
                got = row and (ic.money_db(row[0]), ic.money_db(row[1]), ic.money_db(row[2]), row[3])
                if got != want:
                    wrong += 1
                    if wrong <= 5:
                        print(f"   {chain} store {s} product {i}: archive {want}, database {got}")
            print(f"{chain}: {len(sample)} sampled prices, {wrong} wrong; "
                  f"{len(sp)} stores, {len(wrong_counts)} with a wrong product count")
            problems += wrong + len(wrong_counts)

        # Every product a store lists must have a group price, also for stores that were
        # not in this archive (they keep their last prices).
        lost = conn.execute(
            """SELECT coalesce(sum(n - found), 0)::int, count(*) FILTER (WHERE n <> found) FROM (
                 SELECT bit_count(s.listed) AS n,
                        (SELECT count(*) FROM (SELECT s.listed || ''::bytea AS l OFFSET 0) x
                         JOIN group_prices g ON g.group_id = s.price_group_id
                         JOIN chain_items ci ON ci.id = g.item_id WHERE on_list(x.l, ci.pos)) AS found
                 FROM stores s WHERE s.listed IS NOT NULL) y""").fetchone()
        print(f"all stores: {lost[0]:,} listed products without a price, in {lost[1]} stores")
        problems += lost[0]

        print("\ntable sizes:")
        for name, size in conn.execute(
                """SELECT relname, pg_size_pretty(pg_total_relation_size(c.oid)) FROM pg_class c
                   JOIN pg_namespace n ON n.oid = c.relnamespace
                   WHERE n.nspname = 'public' AND c.relkind = 'r'
                   ORDER BY pg_total_relation_size(c.oid) DESC""").fetchall():
            print(f"   {name}: {size}")
        print("database:", conn.execute(
            "SELECT pg_size_pretty(pg_database_size(current_database()))").fetchone()[0])
        for label, n in conn.execute(
                "SELECT label, store_count FROM price_groups ORDER BY chain_code, id").fetchall():
            print(f"   group: {label}")
    if problems:
        sys.exit(f"{problems} problems found")
    print("all checks passed")


if __name__ == "__main__":
    main()
