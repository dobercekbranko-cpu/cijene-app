#!/usr/bin/env python3
"""Opening hours of the stores, from OpenStreetMap (ODbL; the app shows "Radno vrijeme: © OpenStreetMap").

  python -I osm_shops.py                 one request to the Overpass service, then store what changed
  python -I osm_shops.py --if-due        the same, but only on Sundays or while no store has hours
  python -I osm_shops.py --dry           print the counts, write nothing
  python -I osm_shops.py --file FILE     use a saved Overpass answer instead of asking (with or without --dry)

Reads DATABASE_URL. The chains' price lists hold no opening hours; OpenStreetMap has them for many
shops. A store gets hours only when the match is sure: its exact address is on our map, a shop of
the same chain is within 150 m, and neither of the two has another candidate. Everything else is skipped.

stores.hours is the value as OpenStreetMap writes it ("Mo-Sa 07:00-21:00; Su off"), stores.hours_seen
the day it was read there. Nothing is ever removed: hours that are not found again keep their old
day, so the app can stop showing them. When the service does not answer, the run ends with a warning
and exit code 0.
"""
import argparse
import datetime as dt
import json
import math
import os
import re
import time
import unicodedata
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from dataclasses import dataclass

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
MIN_SHOPS = 1000        # Croatia has several thousand; fewer means a broken answer
NEAR = 150              # metres between our place of the store and the shop on the map
SAME_SPOT = 50          # metres: a point and a building drawn for the same shop
MAX_LENGTH = 120        # longer values are full of exceptions and are skipped, never cut
REFRESH_DAYS = 28       # the reading day of unchanged hours is renewed this often
RETRY_AFTER = 60        # seconds

GROCERY = {"supermarket", "convenience", "wholesale", "department_store", "general", "grocery", "frozen_food"}
# Shops of other kinds count only for the chains that run them: a bakery named "Kaufland" is a
# bakery inside the store, with hours of its own.
ALSO = {
    "pivac": {"butcher", "deli"}, "stanic": {"butcher", "deli"}, "gavranovic": {"butcher", "deli"},
    "dukat": {"dairy", "cheese", "deli"}, "roto": {"beverages", "alcohol", "wine"}, "metro": {"trade"},
}
KINDS = sorted(GROCERY.union(*ALSO.values()))

# Chain code -> how its name is written on the map (lowercase, without diacritics, whole words).
NAMES = {
    "konzum": r"konzum", "kaufland": r"kaufland", "spar": r"(?:inter|euro)?spar", "lidl": r"lidl",
    "tommy": r"tommy", "ktc": r"ktc", "boso": r"boso", "ribola": r"ribola", "eurospin": r"eurospin",
    "plodine": r"plodine", "studenac": r"studenac", "trgovina-krk": r"trgovina krk", "ntl": r"ntl",
    "gavranovic": r"gavranovic", "stridon": r"stridon", "vrutak": r"vrutak", "lorenco": r"lorenco",
    "jadranka_trgovina": r"jadranka(?: trgovina)?", "metro": r"metro", "pivac": r"pivac",
    "zabac": r"zabac", "stanic": r"stanic", "roto": r"roto(?: dinamic)?", "dukat": r"dukat",
    "branka": r"branka", "bure": r"bure",
}


# ------------------------------------------------------------------ OpenStreetMap

def query():
    return ('[out:json][timeout:180];area["ISO3166-1"="HR"]["admin_level"="2"]->.hr;'
            f'nwr["shop"~"^({"|".join(KINDS)})$"](area.hr);out tags center;')


def fetch(user_agent, opener=urllib.request.urlopen, sleep=time.sleep):
    """All shops in one request, asked again once a minute later when it fails."""
    req = urllib.request.Request(os.environ.get("OVERPASS_URL") or OVERPASS_URL,
                                 data=urllib.parse.urlencode({"data": query()}).encode(),
                                 headers={"User-Agent": user_agent})
    for last in (False, True):
        try:
            with opener(req, timeout=200) as resp:
                return json.load(resp)
        except (OSError, ValueError) as e:      # HTTP errors and timeouts are OSErrors
            if last:
                raise
            print(f"no answer ({e}); once more in a minute", flush=True)
            sleep(RETRY_AFTER)


def check_answer(data, at_least=MIN_SHOPS):
    """The shops of an answer. An answer cut short says so in "remark": then nothing is used."""
    if data.get("remark"):
        raise ValueError(f"incomplete answer: {str(data['remark'])[:200]}")
    shops = data.get("elements") or []
    if len(shops) < at_least:
        raise ValueError(f"only {len(shops)} shops in the answer, at least {at_least} expected")
    return shops


# ------------------------------------------------------------------ matching

@dataclass
class Place:
    """A store of ours (id) or a shop on the map (hours)."""
    chain: str
    lat: float
    lon: float
    hours: str | None = None
    id: int = 0


def words(text):
    text = unicodedata.normalize("NFKD", (text or "").lower().replace("đ", "d"))
    return " ".join(re.findall(r"[a-z0-9]+", "".join(c for c in text if not unicodedata.combining(c))))


def chain_of(tags):
    """Our chain code for a shop on the map, or None. Brand and name must not disagree."""
    def codes(*keys):
        texts = [words(tags.get(k)) for k in keys]
        return {c for c, p in NAMES.items() if any(re.search(rf"\b{p}\b", t) for t in texts)}
    found = codes("brand", "name") or codes("operator")
    if len(found) != 1:
        return None
    code = found.pop()
    return code if tags.get("shop") in GROCERY | ALSO.get(code, set()) else None


def from_osm(element):
    tags = element.get("tags") or {}
    code = chain_of(tags)
    at = element if "lat" in element else element.get("center") or {}
    if not code or "lat" not in at or "lon" not in at:
        return None
    hours = " ".join(tags.get("opening_hours", "").split())
    return Place(code, at["lat"], at["lon"], hours if 0 < len(hours) <= MAX_LENGTH else None)


def metres(a, b):
    la, lb = math.radians(a.lat), math.radians(b.lat)
    h = (math.sin((lb - la) / 2) ** 2
         + math.cos(la) * math.cos(lb) * math.sin(math.radians(b.lon - a.lon) / 2) ** 2)
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


def one_per_spot(shops):
    """A shop is often on the map twice, as a point and as a building: keep one."""
    out, answers = [], []
    for s in shops:
        i = next((i for i, o in enumerate(out) if o.chain == s.chain and metres(o, s) < SAME_SPOT), None)
        if i is None:
            out.append(s)
            answers.append({s.hours} - {None})
        else:
            answers[i] |= {s.hours} - {None}
    # Two different answers for one shop are no answer.
    return [Place(o.chain, o.lat, o.lon, a.pop() if len(a) == 1 else None) for o, a in zip(out, answers)]


def match(stores, shops):
    """{store id: shop on the map} where each is the only one within NEAR of the other."""
    by_chain = defaultdict(lambda: ([], []))
    for s in stores:
        by_chain[s.chain][0].append(s)
    for o in shops:
        by_chain[o.chain][1].append(o)
    result = {}
    for mine, theirs in by_chain.values():
        theirs = one_per_spot(theirs)
        left, right = defaultdict(list), defaultdict(list)
        for i, s in enumerate(mine):
            for j, o in enumerate(theirs):
                if metres(s, o) <= NEAR:
                    left[i].append(j)
                    right[j].append(i)
        for i, js in left.items():
            if len(js) == 1 and len(right[js[0]]) == 1:
                result[mine[i].id] = theirs[js[0]]
    return result


def changes(rows, found, today):
    """[(id, hours)] to write, from rows of (id, hours now, day read)."""
    out = []
    for id, old, seen in rows:
        new = found[id].hours if id in found else None
        if new and (new != old or seen is None or (today - seen).days >= REFRESH_DAYS):
            out.append((id, new))
    return out


# ------------------------------------------------------------------ database

def read_stores(conn):
    """Stores with an exact place, still in the price lists: (id, chain, lat, lon, hours, hours_seen)."""
    return conn.execute("""
        SELECT id, chain_code, ST_Y(location::geometry)::float8, ST_X(location::geometry)::float8, hours, hours_seen
        FROM (SELECT *, max(last_seen) OVER (PARTITION BY chain_code) AS newest FROM stores) s
        WHERE location IS NOT NULL AND coalesce(geocode_level, 'address') = 'address'
          AND (last_seen IS NULL OR last_seen >= newest - 30)
        ORDER BY id""").fetchall()


def write(conn, new, today):
    done = conn.execute("""
        UPDATE stores s SET hours = n.hours, hours_seen = %s
        FROM unnest(%s::int[], %s::text[]) AS n(id, hours) WHERE s.id = n.id""",
        (today, [i for i, _ in new], [h for _, h in new])).rowcount
    conn.commit()
    return done


def report(stores, shops, found, new):
    chain = {s.id: s.chain for s in stores}
    total, on_map = Counter(chain.values()), Counter(o.chain for o in shops)
    matched = Counter(chain[i] for i in found)
    hours = Counter(chain[i] for i, o in found.items() if o.hours)
    line = "{:<18}{:>8}{:>8}{:>9}{:>7}"
    print(line.format("chain", "stores", "on map", "matched", "hours"))
    for c in sorted(total):
        print(line.format(c, total[c], on_map[c], matched[c], hours[c]))
    print(line.format("all", len(stores), len(shops), len(found), sum(hours.values())))
    print(f"to write: {len(new)} stores with new, changed or renewed hours")


def warn(text):
    print(f"::warning::opening hours not updated: {' '.join(str(text).split())}")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--dry", action="store_true", help="print the counts, write nothing")
    p.add_argument("--if-due", action="store_true", help="only on Sundays or while no store has hours")
    p.add_argument("--file", help="a saved Overpass answer")
    p.add_argument("--min-shops", type=int, default=MIN_SHOPS, help="for trying it with a small file")
    a = p.parse_args()
    import psycopg

    today = dt.date.today()
    if a.if_due and today.isoweekday() != 7:
        with psycopg.connect(os.environ["DATABASE_URL"], prepare_threshold=None) as conn:
            if conn.execute("SELECT EXISTS (SELECT 1 FROM stores WHERE hours IS NOT NULL)").fetchone()[0]:
                return print("not Sunday, and the stores have hours: skipped")
    try:
        if a.file:
            with open(a.file, encoding="utf-8") as f:
                data = json.load(f)
        else:
            data = fetch(os.environ.get("GEOCODER_USER_AGENT") or "cijene-demo")
        shops = [s for s in map(from_osm, check_answer(data, a.min_shops)) if s]
    except (OSError, ValueError) as e:
        return warn(e)

    # Connected only now: the request can take minutes.
    with psycopg.connect(os.environ["DATABASE_URL"], prepare_threshold=None) as conn:
        rows = read_stores(conn)
        stores = [Place(r[1], r[2], r[3], id=r[0]) for r in rows]
        found = match(stores, shops)
        new = changes([(r[0], r[4], r[5]) for r in rows], found, today)
        report(stores, shops, found, new)
        print("nothing written (--dry)" if a.dry else f"written: {write(conn, new, today)}")


if __name__ == "__main__":
    main()
