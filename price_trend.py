#!/usr/bin/env python3
"""How prices move: for all food together, for each department and for each chain, day by day,
and the products that rose or fell the most in the last month.

  python price_trend.py run     work everything out anew from price_history (a minute at most)
  python price_trend.py show    print what is stored
Reads DATABASE_URL. Everything is worked out inside the database; only the small result is read.

How it is counted:
  * Regular prices only (special offers come and go), food and drink only (FOOD_BELOW).
  * A day's change of a chain's department = the average change of all its products from the day
    before (geometric mean, a product that did not change counts as 0). Products that are new or
    gone that day do not count, so another choice of products moves nothing.
  * A chain = the average of its departments; all food = the average of the departments over all
    chains, where a chain weighs as much as the shops it has. So a hundred chocolates do not
    outvote bread.
  * A price that becomes over three times higher or lower is taken for a mistake or another
    pack and left out.
It is no official inflation: it says nothing about how much of what people buy.
"""
import argparse
import os
import sys

FOOD_BELOW = 100        # categories.id: food and drink (catalog.CATEGORIES)
TOO_MUCH = 3.0          # a change over this many times is a mistake in the list
MOVER_DAYS = 30         # the biggest rises and falls over this many days
MOVER_CHAINS = 3        # ... of products whose price is known in this many chains then and now
MOVER_MIN = 0.05        # ... and that moved at least 5 %
MOVERS = 40             # how many of each are kept

PRICES = f"""
    SELECT h.group_id, h.item_id, h.valid_from AS day, coalesce(h.price, h.special_price)::float8 AS price,
           ci.chain_code AS chain, ci.product_id, c.department, greatest(g.store_count, 1)::float8 AS shops
    FROM price_history h
    JOIN price_groups g ON g.id = h.group_id
    JOIN chain_items ci ON ci.id = h.item_id
    JOIN products p ON p.id = ci.product_id
    JOIN categories c ON c.id = p.cat
    WHERE p.cat < {FOOD_BELOW}
"""

TREND = f"""
WITH prices AS ({PRICES}),
steps AS (   -- each change with the price before it; a listing that ends has price NULL
  SELECT chain, department, day, shops, price,
         lag(price) OVER w AS before, row_number() OVER w AS n
  FROM prices WINDOW w AS (PARTITION BY group_id, item_id ORDER BY day)
),
per_day AS (
  SELECT chain, department, day,
         sum(shops * (CASE WHEN price IS NOT NULL THEN 1 ELSE 0 END
                      - CASE WHEN before IS NOT NULL THEN 1 ELSE 0 END)) AS more,
         sum(CASE WHEN price > 0 AND before > 0 AND abs(ln(price / before)) < ln({TOO_MUCH})
                  THEN shops * ln(price / before) ELSE 0 END) AS moved
  FROM steps GROUP BY 1, 2, 3
),
days AS (SELECT DISTINCT day FROM per_day),
grid AS (
  SELECT d.day, x.chain, x.department, coalesce(p.moved, 0) AS moved,
         sum(coalesce(p.more, 0)) OVER (PARTITION BY x.chain, x.department ORDER BY d.day) AS listed
  FROM days d CROSS JOIN (SELECT DISTINCT chain, department FROM per_day) x
  LEFT JOIN per_day p USING (day, chain, department)
),
by_department AS (
  SELECT day, department, sum(moved) / sum(listed) AS change FROM grid WHERE listed > 0 GROUP BY 1, 2
),
by_chain AS (
  SELECT day, chain, avg(moved / listed) AS change FROM grid WHERE listed > 0 GROUP BY 1, 2
)
INSERT INTO price_trend (day, kind, name, change)
SELECT day, 'all', '', avg(change) FROM by_department GROUP BY 1
UNION ALL SELECT day, 'department', department, change FROM by_department
UNION ALL SELECT day, 'chain', chain, change FROM by_chain
"""

MOVED = f"""
WITH prices AS ({PRICES}),
last AS (SELECT max(day) AS day FROM prices),
then_now AS (   -- the regular price of a product in a chain, then and now (the group with most shops)
  SELECT DISTINCT ON (p.chain, p.product_id) p.chain, p.product_id, a.price AS old, b.price AS new
  FROM (SELECT DISTINCT group_id, item_id, chain, product_id, shops FROM prices) p CROSS JOIN last
  CROSS JOIN LATERAL (SELECT coalesce(h.price, h.special_price)::float8 AS price FROM price_history h
                      WHERE h.group_id = p.group_id AND h.item_id = p.item_id AND h.valid_from <= last.day - {MOVER_DAYS}
                      ORDER BY h.valid_from DESC LIMIT 1) a
  CROSS JOIN LATERAL (SELECT coalesce(h.price, h.special_price)::float8 AS price FROM price_history h
                      WHERE h.group_id = p.group_id AND h.item_id = p.item_id
                      ORDER BY h.valid_from DESC LIMIT 1) b
  WHERE a.price > 0 AND b.price > 0
  ORDER BY p.chain, p.product_id, p.shops DESC, p.item_id
),
moved AS (
  SELECT product_id, count(*) AS chains, percentile_cont(0.5) WITHIN GROUP (ORDER BY new / old) - 1 AS change,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY old) AS old, percentile_cont(0.5) WITHIN GROUP (ORDER BY new) AS new
  FROM then_now WHERE new / old BETWEEN {1 / TOO_MUCH} AND {TOO_MUCH}
  GROUP BY product_id HAVING count(*) >= {MOVER_CHAINS}
),
placed AS (
  SELECT *, row_number() OVER (PARTITION BY change > 0 ORDER BY abs(change) DESC, chains DESC, product_id) AS place
  FROM moved WHERE abs(change) >= {MOVER_MIN}
)
INSERT INTO price_movers (product_id, change, old_price, new_price, chains)
SELECT product_id, change, old, new, chains FROM placed WHERE place <= {MOVERS}
"""


def run(conn):
    with conn.transaction():
        conn.execute("DELETE FROM price_trend")
        conn.execute(TREND)
        conn.execute("DELETE FROM price_movers")
        conn.execute(MOVED)
    show(conn)


def show(conn):
    days = conn.execute("SELECT count(DISTINCT day), min(day), max(day) FROM price_trend").fetchone()
    print(f"price trend: {days[0]} days, {days[1]} to {days[2]}")
    for kind, name, first, change, worst in conn.execute(
            """SELECT kind, name, min(day), exp(sum(change)) - 1, max(abs(change)) FROM price_trend
               GROUP BY 1, 2 ORDER BY kind, 4 DESC"""):
        print(f"  {kind} {name}: {change:+.2%} since {first}, biggest day {worst:.2%}")
    for name, change, old, new, chains in conn.execute(
            """SELECT p.name, m.change, m.old_price, m.new_price, m.chains FROM price_movers m
               JOIN products p ON p.id = m.product_id ORDER BY m.change DESC"""):
        print(f"  {change:+.0%} {name}: {old} -> {new} in {chains} chains")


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
