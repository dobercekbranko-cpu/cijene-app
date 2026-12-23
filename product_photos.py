#!/usr/bin/env python3
"""Product photos (table product_photos, see schema.sql).

  python product_photos.py fill [--limit 1000]           look up photos for products that have none yet
  python product_photos.py remove --product 123 [--reason "request from ..."]
  python product_photos.py remove --gtin 3850104047019    same, found by barcode
  python product_photos.py remove --url https://...       same, found by photo address
  python product_photos.py remove --product 123 --source openfoodfacts   only that source's photo
  python product_photos.py restore --product 123          undo a removal
  python product_photos.py stats
All commands read DATABASE_URL. Run `match_products.py run` first: photos hang on products.

Sources, in the order the app prefers them (view product_image):
  1. manufacturer   not filled yet (manufacturer packshots, when we get them)
  2. openfoodfacts  filled here. Open Food Facts, looked up by barcode. Their photos are
                    CC BY-SA 3.0 (credit "Open Food Facts contributors" and link source_page;
                    the app must show that credit next to the photo). API rules followed: one
                    request at a time, at most 60 product lookups per minute (their limit is 100),
                    slower when they answer 429 (waits as long as they ask),
                    a User-Agent naming the app (no personal data), only the fields we need.
                    Products not found are asked again after RETRY_DAYS.
  3. other sources  none yet. Each photo keeps its source, source_page and licence.
Removal on request is one command (remove). It marks the photo removed and, unless --source is
given, adds a 'blocked' row so that no source can add a photo for that product again.
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

USER_AGENT = "CijeneApp/0.1 (Croatian supermarket price comparison; product photo lookup)"
OFF_API = "https://world.openfoodfacts.org/api/v2/product/{code}?fields=code,image_front_url,image_front_small_url,image_url,image_small_url"
OFF_PAGE = "https://world.openfoodfacts.org/product/{code}"
OFF_LICENCE = "CC BY-SA 3.0, Open Food Facts contributors"
DELAY = 1.0           # seconds between requests: 60 per minute (their limit: 100 per minute)
RETRY_DAYS = 60


def connect():
    import psycopg
    url = os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("DATABASE_URL is not set")
    return psycopg.connect(url, prepare_threshold=None)


def off_code(gtin):
    """Our barcodes are padded to 13 digits; Open Food Facts keeps EAN-8 codes as 8 digits."""
    return gtin[5:] if gtin.startswith("00000") else gtin


class SlowDown(Exception):
    """Open Food Facts asked us to slow down (HTTP 429); args[0] = seconds to wait."""


def off_lookup(code):
    """(image_url, thumb_url) or (None, None) when Open Food Facts has no photo. Raises on
    network trouble so the caller can stop instead of recording false 'not found' rows."""
    req = urllib.request.Request(OFF_API.format(code=code),
                                 headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        if e.code == 404:   # product unknown
            return None, None
        if e.code in (429, 503):
            try:
                wait = int(e.headers.get("Retry-After") or 60)
            except ValueError:
                wait = 60
            raise SlowDown(min(max(wait, 10), 300)) from e
        raise
    p = data.get("product") or {}
    if data.get("status") != 1 or not p:
        return None, None
    img = p.get("image_front_url") or p.get("image_url")
    thumb = p.get("image_front_small_url") or p.get("image_small_url")
    return img, thumb


def fill_openfoodfacts(limit, delay, max_minutes=None):
    with connect() as conn, conn.cursor() as cur:
        # Products with a barcode and no recent Open Food Facts answer, not blocked.
        # Products sold by more chains first (they matter most for comparisons).
        cur.execute("""
            SELECT p.id, p.gtin
            FROM products p
            JOIN chain_items c ON c.product_id = p.id
            LEFT JOIN product_photos f ON f.product_id = p.id AND f.source = 'openfoodfacts'
            WHERE p.gtin IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM product_photos b
                              WHERE b.product_id = p.id AND b.source = 'blocked')
              AND (f.id IS NULL
                   OR (f.image_url IS NULL AND NOT f.removed
                       AND f.checked < current_date - %s))
            GROUP BY p.id, p.gtin
            ORDER BY count(DISTINCT c.chain_code) DESC, p.id
            LIMIT %s""", (RETRY_DAYS, limit))
        todo = cur.fetchall()
        print(f"looking up {len(todo)} products on Open Food Facts "
              f"(about {len(todo) * delay / 60:.0f} minutes)")
        n = 0
        found = errors = slowdowns = 0
        t0 = started = time.monotonic()
        for n, (pid, gtin) in enumerate(todo, 1):
            # Open Food Facts often answers slowly; stop in time so the daily job never times
            # out with work unsaved. The rest is looked up on the next run.
            if max_minutes and time.monotonic() - started > max_minutes * 60:
                print(f"time budget of {max_minutes:g} minutes used up, stopping "
                      f"(will continue on the next run)")
                n -= 1
                break
            code = off_code(gtin)
            try:
                try:
                    img, thumb = off_lookup(code)
                except SlowDown as e:
                    # They asked us to slow down: wait as told, then go at half the speed.
                    slowdowns += 1
                    delay = min(delay * 2, 6.0)
                    print(f"   Open Food Facts asked to slow down; waiting {e.args[0]} s, "
                          f"then one request every {delay:g} s")
                    if slowdowns > 5:
                        print("asked to slow down too often, stopping (will continue on the next run)")
                        break
                    conn.commit()
                    time.sleep(e.args[0])
                    img, thumb = off_lookup(code)
            except SlowDown:
                print("still too many requests, stopping (will continue on the next run)")
                break
            except (urllib.error.URLError, TimeoutError, ValueError) as e:
                errors += 1
                print(f"   {gtin}: {e}")
                if errors >= 10:
                    print("too many errors, stopping (will continue on the next run)")
                    break
                time.sleep(delay * 4)
                continue
            found += bool(img)
            cur.execute("""
                INSERT INTO product_photos(product_id, gtin, source, image_url, thumb_url,
                                           source_page, licence, checked)
                VALUES (%s, %s, 'openfoodfacts', %s, %s, %s, %s, current_date)
                ON CONFLICT (product_id, source) DO UPDATE SET
                  gtin = EXCLUDED.gtin, image_url = EXCLUDED.image_url,
                  thumb_url = EXCLUDED.thumb_url, source_page = EXCLUDED.source_page,
                  licence = EXCLUDED.licence, checked = EXCLUDED.checked
                WHERE NOT product_photos.removed""",
                (pid, gtin, img, thumb, OFF_PAGE.format(code=code) if img else None,
                 OFF_LICENCE if img else None))
            if n % 100 == 0:
                conn.commit()
                print(f"   {n} looked up, {found} photos found")
            time.sleep(max(0.0, delay - (time.monotonic() - t0)))
            t0 = time.monotonic()
        conn.commit()
        print(f"done: {n if todo else 0} of {len(todo)} looked up, {found} photos found, "
              f"{errors} errors, asked to slow down {slowdowns} times")
        stats(cur)


def find_product(cur, a):
    if a.product:
        cur.execute("SELECT id FROM products WHERE id = %s", (a.product,))
    elif a.gtin:
        cur.execute("""SELECT id FROM products WHERE gtin = %s OR gtin = lpad(%s, 13, '0')
                       UNION SELECT product_id FROM product_photos WHERE gtin = %s""",
                    (a.gtin, a.gtin, a.gtin))
    else:
        cur.execute("SELECT DISTINCT product_id FROM product_photos "
                    "WHERE image_url = %s OR thumb_url = %s", (a.url, a.url))
    ids = [r[0] for r in cur.fetchall()]
    if not ids:
        sys.exit("no such product or photo")
    return ids


def remove(a):
    with connect() as conn, conn.cursor() as cur:
        for pid in find_product(cur, a):
            if a.source:
                cur.execute("""UPDATE product_photos SET removed = true, removed_reason = %s,
                               removed_on = current_date WHERE product_id = %s AND source = %s""",
                            (a.reason, pid, a.source))
            else:
                cur.execute("""UPDATE product_photos SET removed = true, removed_reason = %s,
                               removed_on = current_date WHERE product_id = %s""", (a.reason, pid))
                cur.execute("""INSERT INTO product_photos(product_id, source, removed, removed_reason,
                                                          removed_on)
                               VALUES (%s, 'blocked', true, %s, current_date)
                               ON CONFLICT (product_id, source) DO UPDATE SET removed = true,
                                 removed_reason = EXCLUDED.removed_reason, removed_on = current_date""",
                            (pid, a.reason))
            print(f"product {pid}: photo removed" + (f" ({a.source} only)" if a.source else
                                                     "; no source may add one again"))
        conn.commit()


def restore(a):
    with connect() as conn, conn.cursor() as cur:
        for pid in find_product(cur, a):
            cur.execute("DELETE FROM product_photos WHERE product_id = %s AND source = 'blocked'", (pid,))
            cur.execute("""UPDATE product_photos SET removed = false, removed_reason = NULL,
                           removed_on = NULL WHERE product_id = %s""", (pid,))
            print(f"product {pid}: photos restored")
        conn.commit()


def stats(cur=None):
    if cur is None:
        with connect() as conn, conn.cursor() as c:
            return stats(c)
    cur.execute("""SELECT source, count(*) FILTER (WHERE image_url IS NOT NULL AND NOT removed),
                          count(*) FILTER (WHERE image_url IS NULL AND NOT removed),
                          count(*) FILTER (WHERE removed)
                   FROM product_photos GROUP BY source ORDER BY source""")
    for src, ok, none, rem in cur.fetchall():
        print(f"   {src}: {ok} photos, {none} looked up without photo, {rem} removed")
    cur.execute("SELECT count(*) FROM product_image")
    shown = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM products WHERE gtin IS NOT NULL")
    print(f"   products with a photo to show: {shown} (of {cur.fetchone()[0]} with a barcode)")
    cur.execute("SELECT pg_total_relation_size('product_photos')")
    print(f"   product_photos size: {cur.fetchone()[0] / 1e6:.2f} MB")


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fill")
    f.add_argument("--limit", type=int, default=1000)
    f.add_argument("--delay", type=float, default=DELAY)
    f.add_argument("--max-minutes", type=float, default=None,
                   help="stop after this many minutes (the rest waits for the next run)")
    for name in ("remove", "restore"):
        r = sub.add_parser(name)
        g = r.add_mutually_exclusive_group(required=True)
        g.add_argument("--product", type=int)
        g.add_argument("--gtin")
        g.add_argument("--url")
        if name == "remove":
            r.add_argument("--reason", default="removed on request")
            r.add_argument("--source")
    sub.add_parser("stats")
    a = ap.parse_args()
    if a.cmd == "fill":
        fill_openfoodfacts(a.limit, max(a.delay, 0.6), a.max_minutes)   # never faster than 100 per minute
    elif a.cmd == "remove":
        remove(a)
    elif a.cmd == "restore":
        restore(a)
    else:
        stats()


if __name__ == "__main__":
    main()
