#!/usr/bin/env python3
"""How much one chain's regular prices differ between its own shops, and where the most.

  python chain_spread.py run     work it out anew (a minute or two)
  python chain_spread.py show    print what is stored
Reads DATABASE_URL. Everything is worked out inside the database; only the small result is read.

Only shops whose prices are from the chain's last days count, and only regular prices: a special
offer in some shops is no difference in the price list. A price over three times higher elsewhere
in the same chain is taken for a mistake or another pack and left out.
"""
import argparse
import os
import sys

FRESH_DAYS = 7      # a shop counts while its prices are at most this much older than the chain's newest
TOO_MUCH = 3.0
KEPT = 40           # products kept for each chain
LOOKED_AT = 160     # ... after looking at this many of the widest ranges shop by shop

RUN = f"""
CREATE TEMP TABLE live ON COMMIT DROP AS
  SELECT s.id, s.chain_code, s.price_group_id FROM stores s
  JOIN (SELECT chain_code, max(last_seen) AS newest FROM stores GROUP BY 1) n USING (chain_code)
  WHERE s.last_seen >= n.newest - {FRESH_DAYS} AND s.price_group_id IS NOT NULL;
CREATE INDEX ON live (chain_code);
ANALYZE live;

CREATE TEMP TABLE ranges ON COMMIT DROP AS
  WITH ids AS (SELECT chain_code, array_agg(id ORDER BY id) AS ids FROM live GROUP BY 1),
  seen AS (
    SELECT g.item_id, g.price FROM group_prices g
    WHERE g.group_id IN (SELECT price_group_id FROM live) AND (g.special_price IS NULL OR g.special_price < g.price)
    UNION ALL
    SELECT v.item_id, v.price FROM price_variants v JOIN chain_items ci ON ci.id = v.item_id
    JOIN ids ON ids.chain_code = ci.chain_code
    WHERE v.store_ids && ids.ids AND (v.special_price IS NULL OR v.special_price < v.price)
  )
  SELECT ci.chain_code, s.item_id, ci.product_id, ci.pos, min(s.price) AS low, max(s.price) AS high
  FROM seen s JOIN chain_items ci ON ci.id = s.item_id
  WHERE s.price > 0 AND ci.chain_code IN (SELECT chain_code FROM live GROUP BY 1 HAVING count(*) > 1)
  GROUP BY 1, 2, 3, 4;

DELETE FROM chain_spread_products;
DELETE FROM chain_spread;
INSERT INTO chain_spread (chain_code, shops, products, differ, day)
  SELECT r.chain_code, (SELECT count(*) FROM live l WHERE l.chain_code = r.chain_code), count(*),
         count(*) FILTER (WHERE high > low AND high <= low * {TOO_MUCH}),
         (SELECT max(last_seen) FROM stores s WHERE s.chain_code = r.chain_code)
  FROM ranges r GROUP BY 1;

WITH widest AS (
  SELECT * FROM (
    SELECT r.*, row_number() OVER (PARTITION BY chain_code ORDER BY high / low DESC, high DESC, item_id) AS place
    FROM ranges r WHERE product_id IS NOT NULL AND high > low AND high <= low * {TOO_MUCH}) x
  WHERE place <= {LOOKED_AT}
),
by_shop AS (      -- the regular price in every shop that lists the product
  SELECT w.chain_code, w.product_id, w.item_id, l.id AS store_id, coalesce(e.price, g.price) AS price
  FROM widest w JOIN live l ON l.chain_code = w.chain_code JOIN stores s ON s.id = l.id
  LEFT JOIN group_prices g ON g.group_id = l.price_group_id AND g.item_id = w.item_id
                          AND (g.special_price IS NULL OR g.special_price < g.price)
  LEFT JOIN (SELECT u.id AS store_id, v.item_id, v.price, v.special_price
             FROM price_variants v CROSS JOIN LATERAL unnest(v.store_ids) AS u(id)
             WHERE v.item_id IN (SELECT item_id FROM widest)) e ON e.store_id = l.id AND e.item_id = w.item_id
  WHERE on_list(s.listed, w.pos) AND (e.special_price IS NULL OR e.special_price < e.price)
),
ends AS (
  SELECT chain_code, product_id, item_id, min(price) AS low, max(price) AS high, count(*) AS shops
  FROM by_shop WHERE price > 0 GROUP BY 1, 2, 3
),
best AS (         -- one row a product: some chains list the same one twice
  SELECT DISTINCT ON (chain_code, product_id) * FROM ends WHERE high > low AND high <= low * {TOO_MUCH}
  ORDER BY chain_code, product_id, high / low DESC, item_id
),
placed AS (
  SELECT *, row_number() OVER (PARTITION BY chain_code ORDER BY high / low DESC, high DESC, product_id) AS place FROM best
)
INSERT INTO chain_spread_products (chain_code, product_id, low, high, low_store, high_store, low_shops, high_shops, shops)
  SELECT p.chain_code, p.product_id, p.low, p.high, min(b.store_id) FILTER (WHERE b.price = p.low),
         min(b.store_id) FILTER (WHERE b.price = p.high), count(*) FILTER (WHERE b.price = p.low),
         count(*) FILTER (WHERE b.price = p.high), p.shops
  FROM placed p JOIN by_shop b USING (chain_code, item_id) WHERE p.place <= {KEPT} GROUP BY p.chain_code, p.product_id, p.low, p.high, p.shops;
"""


def run(conn):
    with conn.transaction():
        for part in RUN.split(";\n"):
            if part.strip():
                conn.execute(part)
    show(conn)


def show(conn):
    for chain, shops, products, differ in conn.execute("SELECT chain_code, shops, products, differ FROM chain_spread ORDER BY 1").fetchall():
        print(f"{chain}: {shops} shops, {products:,} products, {differ:,} with more than one price ({differ / products:.0%})")
        for name, low, high, a, b, n in conn.execute(
                """SELECT p.name, d.low, d.high, d.low_shops, d.high_shops, d.shops FROM chain_spread_products d
                   JOIN products p ON p.id = d.product_id WHERE d.chain_code = %s ORDER BY d.high / d.low DESC LIMIT 4""", (chain,)):
            print(f"    {name}: {low} in {a} shops, {high} in {b}, of {n}")


def main():
    import psycopg
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("command", choices=["run", "show"])
    a = ap.parse_args()
    url = os.environ.get("DATABASE_URL") or sys.exit("Set DATABASE_URL")
    with psycopg.connect(url, prepare_threshold=None, autocommit=True) as conn:
        (run if a.command == "run" else show)(conn)


if __name__ == "__main__":
    main()
