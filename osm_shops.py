#!/usr/bin/env python3
"""Opening hours of the stores, from OpenStreetMap (ODbL; the app shows "Radno vrijeme: © OpenStreetMap").

  python -I osm_shops.py                 one request to the Overpass service, then store what changed
  python -I osm_shops.py --if-due        the same, but only on Sundays or while no store has hours
  python -I osm_shops.py --dry           print the counts and samples to check by hand, write nothing
  python -I osm_shops.py --file FILE     use a saved Overpass answer instead of asking (with or without --dry)

Reads DATABASE_URL. The chains' price lists hold no opening hours; OpenStreetMap has them for many
shops. A store gets hours only when it is sure which shop on the map it is. In this order (`match`):
  address  the same street and house number in the same town;
  near     our exact place and a shop of the chain within 150 m, clearly closer than any other;
  street   we know only the street: the chain's one shop on that street, or right beside our point;
  town     one store of the chain is left in the town, and one shop of the chain on the map.
In each step neither of the two may have another candidate, and an address that says otherwise rules
a shop out. A store we could place only by its street or town also gets the shop's exact place.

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
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from dataclasses import dataclass, replace

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # -I leaves out the script's own folder
from geocode_stores import clean_address  # noqa: E402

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
    street: str = ""        # words of the street name, without "ulica"
    number: str = ""        # "12a"
    city: str = ""
    zip: str = ""
    level: str = "address"  # how exact our place of the store is: address, street, town, none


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


def address_parts(address):
    """("ante starcevica", "12a") of "Ul. Ante Starčevića 12/A"; the number is empty when there is none."""
    a = clean_address(address)
    m = re.search(r"\s(\d+)\s*[/-]?\s*([A-Za-z]?)\s*(?:[-/,].*)?$", " " + a)
    street = words((" " + a)[:m.start()] if m else a)
    return " ".join(w for w in street.split() if w != "ulica"), (m.group(1) + m.group(2)).lower() if m else ""


def from_osm(element):
    tags = element.get("tags") or {}
    code = chain_of(tags)
    at = element if "lat" in element else element.get("center") or {}
    if not code or "lat" not in at or "lon" not in at:
        return None
    hours = " ".join(tags.get("opening_hours", "").split())
    street, number = address_parts(f'{tags.get("addr:street") or tags.get("addr:place") or ""} {tags.get("addr:housenumber") or ""}')
    return Place(code, at["lat"], at["lon"], hours if 0 < len(hours) <= MAX_LENGTH else None, street=street, number=number,
                 city=words(tags.get("addr:city")), zip=(tags.get("addr:postcode") or "").strip())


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
            out.append(replace(s))
            answers.append({s.hours} - {None})
        else:
            answers[i] |= {s.hours} - {None}
            for part in ("street", "number", "city", "zip"):     # the address may stand on either of them
                if not getattr(out[i], part):
                    setattr(out[i], part, getattr(s, part))
    # Two different answers for one shop are no answer.
    return [replace(o, hours=a.pop() if len(a) == 1 else None) for o, a in zip(out, answers)]


def same_street(a, b):
    """"starcevica" and "ante starcevica" are one street: the shorter name leaves out only first words."""
    x, y = sorted((a.split(), b.split()), key=len)
    return bool(x) and y[-len(x):] == x and (len(x) == len(y) or len(x[-1]) > 4)


def same_town(s, o, near):
    """The shop's own town when it has one, else the distance from our place of the store."""
    if o.city or o.zip:
        if (o.zip and s.zip and o.zip == s.zip) or (o.city and o.city == s.city):
            return True
        if o.city and s.city and o.city != s.city and not (o.zip and o.zip == s.zip):
            return False
    return s.lat is not None and metres(s, o) <= near


def says_otherwise(s, o):
    """The shop's address on the map is another one than the store's in the price list."""
    if not s.street or not o.street:
        return False
    return not same_street(s.street, o.street) or bool(s.number and o.number and s.number != o.number)


def clearly_first(distances):
    """The place of the smallest distance, when no other comes close to it."""
    order = sorted(range(len(distances)), key=distances.__getitem__)
    if len(order) > 1 and distances[order[1]] < max(2 * distances[order[0]], distances[order[0]] + 60):
        return None
    return order[0] if order else None


def match(stores, shops):
    """{store id: shop on the map}, see the top of this file."""
    return {i: o for i, (o, _) in match_how(stores, shops).items()}


def match_how(stores, shops):
    """{store id: (shop on the map, the step that found it)}."""
    by_chain = defaultdict(lambda: ([], []))
    for s in stores:
        by_chain[s.chain][0].append(s)
    for o in shops:
        by_chain[o.chain][1].append(o)
    result = {}
    for mine, theirs in by_chain.values():
        theirs = one_per_spot(theirs)
        towns = Counter(s.city for s in mine)
        left, free = dict(enumerate(mine)), dict(enumerate(theirs))

        def step(how, fits):
            """Join every pair that fits when neither of the two fits another."""
            pairs = [(i, j) for i, s in left.items() for j, o in free.items() if fits(s, o)]
            of_store, of_shop = Counter(i for i, _ in pairs), Counter(j for _, j in pairs)
            for i, j in pairs:
                if of_store[i] == 1 and of_shop[j] == 1:
                    result[mine[i].id] = (theirs[j], how)
                    del left[i], free[j]

        def alone(s, o, metres_around):
            """No other store and no other shop of the chain around the shop that is still without a pair."""
            return (not any(x is not s and x.lat is not None and metres(x, o) <= metres_around for x in left.values())
                    and not any(x is not o and metres(x, o) <= metres_around for x in free.values()))

        step("address", lambda s, o: s.number and s.number == o.number and same_street(s.street, o.street) and same_town(s, o, 5000))

        def closest(s, o):
            if s.level != "address" or s.lat is None or metres(s, o) > NEAR or (metres(s, o) > 60 and says_otherwise(s, o)):
                return False
            others = [x for x in free.values() if metres(s, x) <= 2 * NEAR + 60]
            rivals = [x for x in left.values() if x.level == "address" and x.lat is not None and metres(x, o) <= 2 * NEAR + 60]
            first, back = clearly_first([metres(s, x) for x in others]), clearly_first([metres(x, o) for x in rivals])
            return first is not None and others[first] is o and back is not None and rivals[back] is s
        step("near", closest)

        step("street", lambda s, o: s.level != "address" and o.street and same_street(s.street, o.street)
             and not says_otherwise(s, o) and same_town(s, o, 2500))
        step("street", lambda s, o: s.level == "street" and s.lat is not None and not o.street
             and metres(s, o) <= 400 and alone(s, o, 1000))
        still = Counter(s.city for s in left.values())
        step("town", lambda s, o: s.lat is not None and s.city and towns[s.city] <= 3 and still[s.city] == 1 and not says_otherwise(s, o)
             and (not o.city or o.city == s.city or o.zip == s.zip)
             and metres(s, o) <= (600 if s.level == "address" else 2500) and alone(s, o, 4000))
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
    """Stores still in the price lists: (id, chain, lat, lon, hours, hours_seen, address, city, zipcode, level)."""
    return conn.execute("""
        SELECT id, chain_code, ST_Y(location::geometry)::float8, ST_X(location::geometry)::float8, hours, hours_seen,
               address, city, zipcode, coalesce(geocode_level, CASE WHEN location IS NULL THEN 'none' ELSE 'address' END)
        FROM (SELECT *, max(last_seen) OVER (PARTITION BY chain_code) AS newest FROM stores) s
        WHERE last_seen IS NULL OR last_seen >= newest - 30
        ORDER BY id""").fetchall()


def store_of(row):
    id, chain, lat, lon, _, _, address, city, zipcode, level = row
    street, number = address_parts(address)
    return Place(chain, lat, lon, id=id, street=street, number=number, city=words(city), zip=(zipcode or "").strip(), level=level)


def write(conn, new, today):
    done = conn.execute("""
        UPDATE stores s SET hours = n.hours, hours_seen = %s
        FROM unnest(%s::int[], %s::text[]) AS n(id, hours) WHERE s.id = n.id""",
        (today, [i for i, _ in new], [h for _, h in new])).rowcount
    conn.commit()
    return done


def better_places(stores, found):
    """[(id, lon, lat)]: stores known only by street or town, whose shop on the map is now known."""
    return [(s.id, found[s.id].lon, found[s.id].lat) for s in stores if s.level != "address" and s.id in found]


def write_places(conn, places, today):
    done = conn.execute("""
        UPDATE stores s SET location = ST_SetSRID(ST_MakePoint(n.lon, n.lat), 4326)::geography,
                            geocode_level = 'address', geocode_tried = %s
        FROM unnest(%s::int[], %s::float8[], %s::float8[]) AS n(id, lon, lat) WHERE s.id = n.id""",
        (today, [p[0] for p in places], [p[1] for p in places], [p[2] for p in places])).rowcount
    conn.commit()
    return done


def report(stores, shops, how, new, places):
    chain = {s.id: s.chain for s in stores}
    total, on_map = Counter(chain.values()), Counter(o.chain for o in one_per_spot(shops))
    listed = Counter(o.chain for o in shops if o.hours)
    matched = Counter(chain[i] for i in how)
    hours = Counter(chain[i] for i, (o, _) in how.items() if o.hours)
    line = "{:<18}{:>8}{:>8}{:>12}{:>9}{:>7}"
    print(line.format("chain", "stores", "on map", "with hours", "matched", "hours"))
    for c in sorted(total):
        print(line.format(c, total[c], on_map[c], listed[c], matched[c], hours[c]))
    print(line.format("all", len(stores), sum(on_map.values()), sum(listed.values()), len(how), sum(hours.values())))
    print("found by:", ", ".join(f"{k} {v}" for k, v in Counter(h for _, h in how.values()).most_common()))
    print(f"to write: {len(new)} stores with new, changed or renewed hours, {len(places)} with an exact place at last")


def samples(rows, how, shops, elements, n=25):
    """For checking by hand: some matches of every step, and names on the map that are no chain of ours."""
    import random
    random.seed(7)
    by_id = {r[0]: r for r in rows}
    for step in ("address", "near", "street", "town"):
        ids = [i for i, (_, h) in how.items() if h == step]
        print(f"== {step}: {len(ids)}")
        for i in random.sample(ids, min(n, len(ids))):
            r, o = by_id[i], how[i][0]
            far = f"{metres(store_of(r), o):.0f} m" if r[2] is not None else "no place"
            print(f"  {r[1]}: {r[6]}, {r[8]} {r[7]} [{r[9]}]  <>  {o.street or '-'} {o.number}, {o.zip} {o.city or '-'}  ({far})")
    known = Counter(" ".join((e["tags"].get("name") or "?").split()) for e in elements
                    if (e.get("tags") or {}).get("shop") in GROCERY and not chain_of(e["tags"]))
    print("== shops on the map that are none of our chains:", ", ".join(f"{k} {v}" for k, v in known.most_common(80)))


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
        elements = check_answer(data, a.min_shops)
        shops = [s for s in map(from_osm, elements) if s]
    except (OSError, ValueError) as e:
        return warn(e)

    # Connected only now: the request can take minutes.
    with psycopg.connect(os.environ["DATABASE_URL"], prepare_threshold=None) as conn:
        rows = read_stores(conn)
        stores = [store_of(r) for r in rows]
        how = match_how(stores, shops)
        found = {i: o for i, (o, _) in how.items()}
        new, places = changes([(r[0], r[4], r[5]) for r in rows], found, today), better_places(stores, found)
        report(stores, shops, how, new, places)
        if a.dry:
            samples(rows, how, shops, elements)
            return print("nothing written (--dry)")
        print(f"written: hours of {write(conn, new, today)} stores, places of {write_places(conn, places, today)}")


if __name__ == "__main__":
    main()
