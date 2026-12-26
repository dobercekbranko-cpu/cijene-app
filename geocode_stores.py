#!/usr/bin/env python3
"""Give stores map coordinates using OpenStreetMap's free Nominatim service.

  python geocode_stores.py [max_stores]      (reads DATABASE_URL)
  python geocode_stores.py --try "address|city|zipcode" ...   (no database; prints what is found)

Nominatim allows at most 1 request per second and requires an identifying
User-Agent: set GEOCODER_USER_AGENT to something like "cijene-demo (you@example.com)".

The chains often shorten addresses ("Ul.", "A. Starčevića", "Trg Hr. Mučenika"), which
OpenStreetMap does not recognise. So each store is tried in steps, from exact to rough:
  1. the cleaned address in its town (shortened words written out, initials dropped);
  2. the street without the house number in its town;
  3. the postcode and town.
The most exact result of all tries is kept. stores.geocode_level records how exact it is:
address, street, town, or none (not found). Stores not found, or found only to the town,
are tried again after RETRY_DAYS days.
"""
import datetime as dt
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

RETRY_DAYS = 14
PAUSE = 1.1  # seconds between requests (Nominatim allows 1 per second)

# Shortened words -> full words (matched as whole words, any case, with or without a dot).
WORDS = {
    "ul": "Ulica", "al": "Aleja", "av": "Avenija", "hr": "hrvatskih", "hrv": "hrvatskih",
    "sv": "Svetog", "kr": "kralja", "bl": "blaženog", "prof": "profesora", "fra": "fra",
    "dr": "",   # OpenStreetMap writes "Ulica dr. Franje Tuđmana"; searching without it works best
}
# Words that only say what kind of street it is; dropping them is a last try at the name.
STREET_TYPES = r"^(Ulica|Aleja|Avenija|Trg|Put|Obala|Cesta|Prilaz|Šetalište|Vijenac)\s+"
UPPER = "A-ZČĆŽŠĐ"
LOWER = "a-zčćžšđ"


def clean_address(address):
    """Write out shortened words and drop first-name initials."""
    a = " ".join((address or "").replace(",", " ").split())
    a = re.sub(r"\b(bb|b\.b\.|kc\s*br\.?|k\.?\s*br\.?)(?=\s|$)", " ", a, flags=re.I)  # "no number" / "house no."
    a = re.sub(r"\bbr\.\s*(?=\d)", " ", a, flags=re.I)                                  # "Radića Br.2"
    a = re.sub(r"\b(" + "|".join(WORDS) + r")\b\.?\s*", lambda m: (WORDS[m.group(1).lower()] + " ").lstrip(),
               a, flags=re.I)
    # Initials such as "A. ", "B.", "Lj " before a capitalised word: drop them.
    a = re.sub(rf"\b[{UPPER}][{LOWER}]?\.\s*(?=[{UPPER}])", "", a)
    a = re.sub(rf"\b(Lj|Nj|Dž)\s+(?=[{UPPER}])", "", a)
    # "114 Brigade 6" -> "Ulica 114. brigade 6"
    a = re.sub(r"^(\d+)\.?\s+(brigade|gardijske)\b", r"Ulica \1. \2", a, flags=re.I)
    return " ".join(a.split())


def street_only(address):
    """The street name without the house number ("Ulica Luke 54" -> "Ulica Luke")."""
    s = re.sub(r"\s+\d+\s*[A-Za-z]?(\s*[-/]\s*\d+\s*[A-Za-z]?)?$", "", address).strip()
    return s if s != address and re.search(rf"[{LOWER}{UPPER}]{{3}}", s) else None


def search(params, user_agent, limit=1):
    """The hits for a query, best first (an empty list when there are none)."""
    q = {"format": "json", "limit": limit, "countrycodes": "hr", "addressdetails": 1, **params}
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(q)
    req = urllib.request.Request(url, headers={"User-Agent": user_agent})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.load(resp)
    time.sleep(PAUSE)
    return data


def plausible(hit, zipcode):
    """Reject a hit in another part of Croatia (postcode region differs)."""
    pc = (hit.get("address") or {}).get("postcode", "")
    z = (zipcode or "").strip()
    return not (pc[:2].isdigit() and z[:2].isdigit() and pc[:2] != z[:2])


# Parts of a town: "Gradec" is a quarter of Zagreb, and also a village of its own near Vrbovec.
TOWN_PARTS = {"suburb", "quarter", "neighbourhood", "city_block", "borough", "city_district"}


def best_town(hits, zipcode):
    """The town a shop's city means: the one with its postcode, else a place of its own before a
    part of another town."""
    def rank(hit):
        pc = (hit.get("address") or {}).get("postcode", "")
        return (pc != zipcode, hit.get("addresstype") in TOWN_PARTS)
    hits = [h for h in hits if plausible(h, zipcode)]
    return min(hits, key=rank) if hits else None


def find(address, city, zipcode, user_agent):
    """Return (lon, lat, level) or None. May raise on network problems."""
    city = (city or "").strip()
    zipcode = (zipcode or "").strip()
    town = f"{zipcode} {city}".strip()
    a = clean_address(address)
    st = street_only(a)
    bare = re.sub(STREET_TYPES, "", a, flags=re.I)  # "Aleja Božidara Magovca 26" -> "Božidara Magovca 26"
    attempts = [({"street": a, "city": city, "postalcode": zipcode}, "address"),
                ({"q": f"{a}, {town}"}, "address"),
                ({"q": f"{bare}, {town}"}, "address")]
    # "Gradec 134" in Gradec: a village without street names, so there is no street to look for.
    if st and st.lower() != city.lower():
        attempts.append(({"street": st, "city": city}, "street"))
        attempts.append(({"q": f"{st}, {town}"}, "street"))
    attempts.append(({"city": city, "postalcode": zipcode}, "town"))
    attempts.append(({"q": town}, "town"))
    rank = {"address": 3, "street": 2, "town": 1}
    best, tried = None, set()
    for params, wanted in attempts:
        if best and rank[best[2]] >= rank[wanted]:
            break  # nothing better can come from the remaining, rougher tries
        params = {k: v for k, v in params.items() if v}
        key = tuple(sorted(params.items()))
        if not params or key in tried or (wanted != "town" and not a):
            continue
        tried.add(key)
        if wanted == "town":
            hit = best_town(search(params, user_agent, 5), zipcode)
        else:
            hit = next((h for h in search(params, user_agent) if plausible(h, zipcode)), None)
        if not hit:
            continue
        details = hit.get("address") or {}
        level = ("address" if "house_number" in details else "street" if "road" in details
                 else "town")
        if rank[level] > rank[wanted]:
            level = wanted
        if not best or rank[level] > rank[best[2]]:
            best = (float(hit["lon"]), float(hit["lat"]), level)
    return best


def try_addresses(items, ua):
    for item in items:
        address, city, zipcode = (item.split("|") + ["", ""])[:3]
        print(f"{item}\n   cleaned: {clean_address(address)}\n   found:   {find(address, city, zipcode, ua)}")


def main():
    ua = os.environ.get("GEOCODER_USER_AGENT", "cijene-demo")
    if len(sys.argv) > 1 and sys.argv[1] == "--try":
        return try_addresses(sys.argv[2:], ua)

    import psycopg

    limit = int(sys.argv[1]) if len(sys.argv) > 1 else 150
    today = dt.date.today()
    with psycopg.connect(os.environ["DATABASE_URL"], prepare_threshold=None) as conn:
        # New stores first, then stores the first geocoder missed (level not set), then
        # stores not found, or found only to the town, RETRY_DAYS days ago.
        rows = conn.execute(
            """SELECT id, address, city, zipcode FROM stores
               WHERE coalesce(address, '') <> ''
                 AND ((location IS NULL AND (geocode_tried IS NULL OR geocode_level IS NULL))
                      OR ((geocode_level IN ('none', 'town')
                           OR (geocode_level = 'street' AND starts_with(lower(address), lower(city) || ' ')
                               AND substr(address, length(city) + 2) ~ '^[0-9]+[A-Za-z]?$')) AND geocode_tried < %s::date - %s))
               ORDER BY geocode_tried NULLS FIRST, id LIMIT %s""",
            (today, RETRY_DAYS, limit)).fetchall()
        print(f"{len(rows)} stores to look up")
        counts = {}
        for sid, address, city, zipcode in rows:
            try:
                found = find(address, city, zipcode, ua)
            except Exception as e:  # network or rate-limit problem: try again on the next run
                print(f"  store {sid}: {e}")
                time.sleep(5)
                continue
            if found:
                lon, lat, level = found
                conn.execute(
                    """UPDATE stores SET location = ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography,
                       geocode_tried = %s, geocode_level = %s WHERE id = %s""",
                    (lon, lat, today, level, sid))
                if level != "address":
                    print(f"  {level} only: {address}, {zipcode} {city}")
            else:
                level = "none"
                # A store retried from town level keeps its town point.
                conn.execute("""UPDATE stores SET geocode_tried = %s,
                                geocode_level = CASE WHEN location IS NULL THEN 'none' ELSE geocode_level END
                                WHERE id = %s""", (today, sid))
                print(f"  not found: {address}, {zipcode} {city}")
            conn.commit()
            counts[level] = counts.get(level, 0) + 1
        left = conn.execute("SELECT count(*) FROM stores WHERE location IS NULL").fetchone()[0]
    print("geocoding finished:", ", ".join(f"{k} {v}" for k, v in sorted(counts.items())) or "nothing to do",
          f"; stores still without a location: {left}")


if __name__ == "__main__":
    main()
