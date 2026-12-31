#!/usr/bin/env python3
"""How food prices moved since the first published lists (15 May 2025), on the coast and inland.

  python price_index.py run [--max-minutes 240]   read the sample days that are still missing and store the index
  python price_index.py try DAY DAY [...]         read these days and print the result (no database)
  python price_index.py show                      print what is stored
The archive of a past day never changes, so each sample day is read once: the 1st and the 16th of
every month. Only the big chains below are read, straight from the archive (about 100 MB a day),
and only a small result is stored: some rows for each day.

How it is counted (like price_trend.py, on fewer days and over a longer time):
  * Up to STORES shops of each chain on the coast and as many inland, always the same ones while
    they exist. A product's price in a chain and region is the middle one of these shops.
  * Regular prices only. While a chain publishes just the price on offer, the last regular price stays.
  * The change of a chain's department = the average change of all its food products known on both
    days (geometric mean). A department = the average of the chains, each weighing as much as the
    shops it has in the region; all food = the average of the departments.
  * "gap" = how much dearer the same product of the same chain is on the coast than inland.
The coast is every shop whose postcode belongs to the counties by the sea.
It is no official inflation: it says nothing about how much of what people buy.
"""
import argparse
import csv
import datetime as dt
import hashlib
import io
import math
import os
import statistics
import sys
import time
import zipfile
from collections import defaultdict

import catalog
import import_cijene as ic

CHAINS = ["konzum", "kaufland", "spar", "lidl", "plodine", "studenac", "tommy", "ktc", "eurospin"]
FIRST = dt.date(2025, 5, 16)
COAST = ("20", "21", "22", "23", "51", "52")     # Dubrovnik, Split, Sibenik, Zadar, Rijeka, Istria
STORES = 12             # shops read of each chain in each region
FOOD_BELOW = 100        # as in price_trend.py
TOO_MUCH = 3.0
FORGET_DAYS = 130       # a price not seen for so long is no longer compared with
LATER = 3               # a chain missing on a sample day is taken from one of the next days
REGIONS = ("all", "coast", "inland")
DEPARTMENT = {code: dep for i, dep, code, _ in catalog.CATEGORIES if i < FOOD_BELOW}


def sample_days(until):
    out, d = [FIRST], dt.date(2025, 6, 1)
    while d <= until:
        out.append(d)
        d = d.replace(day=16) if d.day == 1 else (d.replace(day=28) + dt.timedelta(days=5)).replace(day=1)
    return out


def region(zipcode):
    z = "".join(c for c in zipcode if c.isdigit())
    return None if len(z) != 5 else "coast" if z.startswith(COAST) else "inland"


def pick(stores):
    """stores: {id: region} -> the shops to read, always the same while they exist."""
    out = {}
    for r in ("coast", "inland"):
        ids = sorted((s for s, x in stores.items() if x == r), key=lambda s: hashlib.md5(s.encode()).hexdigest())
        out.update({s: r for s in ids[:STORES]})
    return out


def rows(zf, member):
    """(header, rows) of a file, quickly: lines without quotes are split by hand."""
    text = io.TextIOWrapper(zf.open(member), encoding=ic.detect_encoding(zf, member), errors="replace", newline="")
    first = text.readline()
    delim = ";" if first.count(";") > first.count(",") else ","
    head = [ic.clean_header(h) for h in next(csv.reader([first], delimiter=delim))]
    return head, text, delim


def shops_of(zf, member):
    """(store id, town, region or None) of a stores.csv"""
    head, text, delim = rows(zf, member)
    m, _ = ic.map_columns("stores", head)
    for r in csv.DictReader(text, fieldnames=head, delimiter=delim):
        yield ic.get(r, m, "store_code"), ic.fold(ic.get(r, m, "city")), region(ic.get(r, m, "zipcode"))


def towns_of(zf):
    """{town: region}, from the chains that write postcodes, for those that do not."""
    votes = defaultdict(lambda: defaultdict(int))
    for parts in ic.find_files(zf).values():
        for _, town, where in shops_of(zf, parts["stores"]) if "stores" in parts else ():
            if town and where:
                votes[town][where] += 1
    return {t: max(v, key=v.get) for t, v in votes.items()}


def read_chain(zf, parts, departments, towns=None):
    """({region: {product: regular price}}, {region: number of shops}, {product: department})"""
    stores, unknown = {}, 0
    for code, town, where in shops_of(zf, parts["stores"]):
        where = where or (towns or {}).get(town)
        if where:
            stores[code] = where
        else:
            unknown += 1
    if unknown > len(stores) / 4:
        print(f"  {parts['stores']}: {unknown} shops of {unknown + len(stores)} without a known place")
    chosen = pick(stores)
    count = {"all": len(stores), "coast": sum(x == "coast" for x in stores.values()), "inland": sum(x == "inland" for x in stores.values())}

    names = {}
    head, text, delim = rows(zf, parts["products"])
    m, missing = ic.map_columns("products", head)
    if missing:
        raise ValueError(f"products.csv lacks {missing}")
    for r in csv.DictReader(text, fieldnames=head, delimiter=delim):
        name = ic.get(r, m, "name")
        if name not in departments:
            departments[name] = DEPARTMENT.get(catalog.name_category(catalog.fold(name).replace("_", " ") + " "))
        if departments[name]:
            names[ic.get(r, m, "item_code")] = departments[name]

    head, text, delim = rows(zf, parts["prices"])
    m, missing = ic.map_columns("prices", head)
    if missing:
        raise ValueError(f"prices.csv lacks {missing}")
    si, ii, pi = (head.index(m[k]) for k in ("store_code", "item_code", "price"))
    sp = head.index(m["special_price"]) if "special_price" in m else None
    seen = defaultdict(list)
    for line in text:
        c = next(csv.reader([line], delimiter=delim)) if '"' in line else line.rstrip("\r\n").split(delim)
        if len(c) <= max(si, ii, pi):
            continue
        where = chosen.get(c[si])
        if where is None or c[ii] not in names:
            continue
        price, special = ic.num(c[pi]), ic.num(c[sp]) if sp is not None and sp < len(c) else None
        if price and price > 0 and not (special and special >= price):
            seen[where, c[ii]].append(price)
    out = {r: {} for r in REGIONS}
    for (where, item), prices in seen.items():
        out[where][item] = statistics.median(prices)
    for item in {i for _, i in seen}:
        out["all"][item] = statistics.median([p for w in ("coast", "inland") for p in seen.get((w, item), ())])
    return out, count, names


def open_archives(day):
    """Each chain's files on the sample day, or on the first later day that has it."""
    wanted, found = set(CHAINS), {}
    for k in range(LATER + 1):
        d = day + dt.timedelta(days=k)
        if not wanted or d >= dt.date.today():
            break
        try:
            zf = zipfile.ZipFile(io.BufferedReader(ic.RemoteFile(ic.URL_TEMPLATE.format(date=d.isoformat())), 1 << 20))
        except (OSError, zipfile.BadZipFile) as e:
            print(f"  archive of {d}: {type(e).__name__} {e}")
            continue
        for chain, parts in ic.find_files(zf).items():
            if chain in wanted and len(parts) == 3:
                found[chain] = (zf, parts)
        wanted -= set(found)
    return found


class Index:
    """The last known prices, and the change of every new day against them."""

    def __init__(self):
        self.last = defaultdict(dict)       # (chain, region) -> {product: (price, day)}
        self.departments = {}               # product name -> department

    def add(self, day, chains):
        """chains: {chain: (prices, shops, departments of products)} -> rows (region, kind, name, change)"""
        change, out = defaultdict(dict), []
        for chain, (prices, shops, deps) in chains.items():
            for r in REGIONS:
                logs, last = defaultdict(list), self.last[chain, r]
                for item, p in prices[r].items():
                    old = last.get(item)
                    if old and (day - old[1]).days <= FORGET_DAYS and abs(math.log(p / old[0])) < math.log(TOO_MUCH):
                        logs[deps[item]].append(math.log(p / old[0]))
                    last[item] = (p, day)
                means = {d: statistics.fmean(v) for d, v in logs.items() if len(v) >= 5}
                for d, v in means.items():
                    change[r, d][chain] = (v, shops[r])
                if means:
                    out.append((r, "chain", chain, statistics.fmean(means.values())))
        for r in REGIONS:
            means = {d: sum(v * w for v, w in x.values()) / sum(w for _, w in x.values())
                     for (rr, d), x in change.items() if rr == r and sum(w for _, w in x.values())}
            out += [(r, "department", d, v) for d, v in means.items()]
            if means:
                out.append((r, "all", "", statistics.fmean(means.values())))
        return out + self.gaps(chains)

    @staticmethod
    def gaps(chains):
        out, by = [], defaultdict(dict)
        for chain, (prices, shops, deps) in chains.items():
            logs = defaultdict(list)
            for item, p in prices["coast"].items():
                q = prices["inland"].get(item)
                if q and abs(math.log(p / q)) < math.log(TOO_MUCH):
                    logs[deps[item]].append(math.log(p / q))
            means = {d: statistics.fmean(v) for d, v in logs.items() if len(v) >= 5}
            for d, v in means.items():
                by[d][chain] = (v, shops["all"])
            if means:
                out.append(("gap", "chain", chain, statistics.fmean(means.values())))
        means = {d: sum(v * w for v, w in x.values()) / sum(w for _, w in x.values()) for d, x in by.items()}
        out += [("gap", "department", d, v) for d, v in means.items()]
        if means:
            out.append(("gap", "all", "", statistics.fmean(means.values())))
        return out

    def read(self, day):
        t0, chains, towns = time.time(), {}, {}
        for chain, (zf, parts) in open_archives(day).items():
            try:
                if id(zf) not in towns:
                    towns[id(zf)] = towns_of(zf)
                prices, shops, deps = read_chain(zf, parts, self.departments, towns[id(zf)])
            except (OSError, ValueError, zipfile.BadZipFile, KeyError) as e:
                print(f"  {chain}: {type(e).__name__} {e}")
                continue
            if prices["all"]:
                chains[chain] = (prices, shops, deps)
            else:
                print(f"  {chain}: no regular price of food found")
        result = self.add(day, chains)
        found = {(r, k, n): v for r, k, n, v in result}
        print(f"{day}: {len(chains)} chains, " + ", ".join(f"{c} {len(p[0]['all']):,}" for c, p in sorted(chains.items())) +
              f"; all {found.get(('all', 'all', ''), 0):+.2%}, coast {found.get(('coast', 'all', ''), 0):+.2%}, "
              f"inland {found.get(('inland', 'all', ''), 0):+.2%}, coast dearer by {found.get(('gap', 'all', ''), 0):+.2%} ({time.time() - t0:.0f} s)", flush=True)
        return result


def run(conn, max_minutes):
    t0 = time.time()
    done = [d for (d,) in conn.execute("SELECT DISTINCT day FROM price_index ORDER BY 1")]
    days = sample_days(dt.date.today() - dt.timedelta(days=1))
    todo = [d for d in days if not done or d > done[-1]]
    if not todo:
        print(f"price index: {len(done)} days up to {done[-1]}, nothing new to read")
        return
    index = Index()
    for d in done[-3:]:             # the last known prices, to compare the new day with
        index.read(d)
    for d in todo:
        if (time.time() - t0) / 60 > max_minutes:
            print("out of time; the rest is read next time")
            break
        result = index.read(d)
        if not any(r == "all" and k == "chain" for r, k, _, _ in result) and done:
            print(f"  nothing to compare on {d}, left out")
            continue
        with conn.transaction():
            conn.cursor().executemany("INSERT INTO price_index (day, region, kind, name, change) VALUES (%s, %s, %s, %s, %s)",
                                      [(d, *x) for x in result])
        done.append(d)
    show(conn)


def show(conn):
    print("since the first day:")
    for r, k, n, v, first in conn.execute(
            """SELECT region, kind, name, exp(sum(change)) - 1, min(day) FROM price_index WHERE region <> 'gap'
               GROUP BY 1, 2, 3 ORDER BY 1, 2, 4 DESC"""):
        print(f"  {r} {k} {n}: {v:+.1%} since {first}")
    for d, v in conn.execute("SELECT day, change FROM price_index WHERE region = 'gap' AND kind = 'all' ORDER BY 1"):
        print(f"  {d}: coast dearer by {v:+.2%}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    sub = ap.add_subparsers(dest="command", required=True)
    r = sub.add_parser("run")
    r.add_argument("--max-minutes", type=float, default=240)
    t = sub.add_parser("try")
    t.add_argument("days", nargs="+", type=dt.date.fromisoformat)
    sub.add_parser("show")
    a = ap.parse_args()
    if a.command == "try":
        index = Index()
        for d in sorted(a.days):
            for x in sorted(index.read(d)):
                print("   ", x[0], x[1], x[2], f"{x[3]:+.2%}")
        return
    import psycopg
    url = os.environ.get("DATABASE_URL") or sys.exit("Set DATABASE_URL")
    with psycopg.connect(url, prepare_threshold=None, autocommit=True) as conn:
        run(conn, a.max_minutes) if a.command == "run" else show(conn)


if __name__ == "__main__":
    main()
