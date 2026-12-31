#!/usr/bin/env python3
"""How food prices moved since the first published lists (15 May 2025), on the coast and inland.

  python price_index.py run [--max-minutes 240]   read the sample days that are still missing and store the index
  python price_index.py try DAY DAY [...]         read these days and print the result (no database)
  python price_index.py show                      print what is stored
The archive of a past day never changes, so each sample day is read once: the 1st and the 16th of
every month. Only the big chains below are read, straight from the archive (about 100 MB a day),
and only a small result is stored: some rows for each day.

How it is counted:
  * Up to STORES shops of each chain on the coast and as many inland, the same ones as long as they
    exist. A product's price in a chain and region is the middle one of these shops.
  * Regular prices only.
  * For each department of a chain in a region: the line through all days that fits all its products
    best, when each product has its own height (a "time-product dummy" index). Unlike adding up the
    changes from day to day, it does not drift down when products are sold off before they vanish.
  * The change of a chain = the average of its departments; its coast and inland weigh as much as the
    shops there. A department = the average of the chains, weighing as much as their shops; all food =
    the average of the departments. On a day without a chain's files its line is drawn straight on.
  * "gap" = how much dearer the same product of the same chain is on the coast than inland.
The prices of the products read are kept in the database, packed (table price_index_memory, a few MB),
so that a new day needs only that day's archive; every day is then worked out anew.
The coast is every shop whose postcode belongs to the counties by the sea.
It is no official inflation: it says nothing about how much of what people buy.
"""
import argparse
import csv
import datetime as dt
import functools
import hashlib
import io
import json
import lzma
import math
import os
import statistics
import sys
import time
import zipfile
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from itertools import repeat

import numpy as np

import catalog
import import_cijene as ic

CHAINS = ["konzum", "kaufland", "spar", "lidl", "plodine", "studenac", "tommy", "ktc", "eurospin"]
FIRST = dt.date(2025, 5, 16)
COAST = ("20", "21", "22", "23", "51", "52")     # Dubrovnik, Split, Sibenik, Zadar, Rijeka, Istria
STORES = 12             # shops read of each chain in each region
FOOD_BELOW = 100        # as in price_trend.py
TOO_MUCH = 3.0          # three times a product's middle price or a third of it: surely a wrong price
ENOUGH = 5              # products a department of a chain needs on a day
LATER = 3               # a chain missing on a sample day is taken from one of the next days
HALF = 0.5              # ... and so is one with prices of less than half its usual products (holidays)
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


def pick(stores, before=()):
    """stores: {id: region} -> the shops to read: those read before (`before`, in that order) while
    they exist, then others."""
    out, rank = {}, {s: i for i, s in enumerate(before)}
    for r in ("coast", "inland"):
        ids = sorted((s for s, x in stores.items() if x == r), key=lambda s: (rank.get(s, len(rank)), hashlib.md5(s.encode()).hexdigest()))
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


def read_chain(zf, parts, departments, towns=None, before=()):
    """({region: {product: regular price}}, {region: number of shops}, {product: department}, shops read)"""
    stores, unknown = {}, 0
    for code, town, where in shops_of(zf, parts["stores"]):
        where = where or (towns or {}).get(town)
        if where:
            stores[code] = where
        else:
            unknown += 1
    if unknown > len(stores) / 4:
        print(f"  {parts['stores']}: {unknown} shops of {unknown + len(stores)} without a known place")
    chosen = pick(stores, before)
    count = {"coast": sum(x == "coast" for x in stores.values()), "inland": sum(x == "inland" for x in stores.values())}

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
    out = {"coast": {}, "inland": {}}
    for (where, item), prices in seen.items():
        out[where][item] = statistics.median(prices)
    return out, count, names, list(chosen)


_open = {}          # in each worker: {address: (archive, its files, town -> region)}, the newest only
_departments = {}   # product name -> department


def archive(day):
    if day not in _open:
        zf = zipfile.ZipFile(io.BufferedReader(ic.RemoteFile(ic.URL_TEMPLATE.format(date=day.isoformat())), 1 << 20))
        files = ic.find_files(zf)
        if len(_open) > LATER:
            _open.clear()
        _open[day] = (zf, files, towns_of(zf))
    return _open[day]


def read_one(day, chain, before, usual):
    """What read_chain gives for the sample day, or for the first of the next days that has the chain
    with enough products. usual: {region: products on the day before}."""
    trouble = []
    for k in range(LATER + 1):
        d = day + dt.timedelta(days=k)
        if d >= dt.date.today():
            break
        try:
            zf, files, towns = archive(d)
            if len(files.get(chain, ())) < 3:
                continue
            got = read_chain(zf, files[chain], _departments, towns, before)
            if any(got[0].values()) and all(len(got[0][r]) >= HALF * n for r, n in usual.items()):
                return got, trouble
            trouble.append(f"{chain} on {d}: only {len(got[0]['coast']):,} products on the coast and {len(got[0]['inland']):,} inland, left out")
        except (OSError, ValueError, zipfile.BadZipFile, KeyError) as e:
            trouble.append(f"{chain} on {d}: {type(e).__name__} {e}")
    return None, trouble


class Table:
    """The regular prices of one chain in one region: a row per product, a column per day (0 = none)."""

    def __init__(self, codes=(), deps=(), cents=None):
        self.pos = {c: i for i, c in enumerate(codes)}
        self.deps = list(deps)
        self.cents = cents if cents is not None else np.zeros((0, 0), np.int32)

    def add(self, prices, deps):
        for item in prices:
            if item not in self.pos:
                self.pos[item] = len(self.deps)
                self.deps.append(deps[item])
        grown = np.zeros((len(self.deps), self.cents.shape[1] + 1), np.int32)
        grown[:self.cents.shape[0], :-1] = self.cents
        for item, p in prices.items():
            grown[self.pos[item], -1] = round(p * 100)
        self.cents = grown

    def pack(self):
        """Prices seldom change, so the differences from day to day are nearly all 0 and pack well."""
        known = self.cents > 0
        filled = self.cents.copy()
        for t in range(1, filled.shape[1]):
            filled[:, t] = np.where(known[:, t], filled[:, t], filled[:, t - 1])
        head = json.dumps([list(self.pos), self.deps, self.cents.shape]).encode()
        body = np.diff(filled, axis=1, prepend=0).astype("<i4").T.tobytes() + np.packbits(known.T).tobytes()
        return lzma.compress(len(head).to_bytes(4, "little") + head + body)

    @classmethod
    def unpack(cls, data):
        raw = lzma.decompress(data)
        n = int.from_bytes(raw[:4], "little")
        codes, deps, (rows_, days) = json.loads(raw[4:4 + n])
        size = rows_ * days
        diff = np.frombuffer(raw, "<i4", size, 4 + n).reshape(days, rows_).T
        known = np.unpackbits(np.frombuffer(raw, np.uint8, -1, 4 + n + 4 * size), count=size).reshape(days, rows_).T
        return cls(codes, deps, (np.cumsum(diff, axis=1) * known).astype(np.int32))


def line(cents):
    """The common movement (ln) of a department's products, 0 on its first day; nan before it, after
    its last day too, and drawn straight over days without enough products in between."""
    y = np.log(np.where(cents > 0, cents, 1).astype(float))
    known = cents > 0
    middle = np.ma.median(np.ma.array(y, mask=~known), axis=1).filled(0)
    known &= np.abs(y - middle[:, None]) < math.log(TOO_MUCH)
    known &= known.sum(axis=0) >= ENOUGH
    keep = known.sum(axis=1) >= 2
    y, known = y[keep] * known[keep], known[keep]
    per_row, per_day = known.sum(axis=1), known.sum(axis=0)
    days = np.flatnonzero(per_day >= ENOUGH)
    out = np.full(cents.shape[1], np.nan)
    if len(days) < 2:
        return out
    d = np.zeros(cents.shape[1])
    for _ in range(2000):
        height = (y - known * d).sum(axis=1) / np.maximum(per_row, 1)
        new = (y - known * height[:, None]).sum(axis=0) / np.maximum(per_day, 1)
        new -= new[days[0]]
        moved = np.abs(new - d)[days].max()
        d = new
        if moved < 1e-7:
            break
    span = np.arange(days[0], days[-1] + 1)
    out[span] = np.interp(span, days, d[days])
    return out


def mean(pairs):
    """Weighted average of (values per day, weight), of those known on each day; nan where none is."""
    top = bottom = 0
    for v, w in pairs:
        ok = ~np.isnan(v)
        top, bottom = top + np.where(ok, v, 0) * w, bottom + ok * w
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(np.asarray(bottom) > 0, top / bottom, np.nan)


class Index:
    def __init__(self):
        self.days = []
        self.tables = {}                    # (chain, region) -> Table
        self.shops = defaultdict(dict)      # chain -> {region: number of shops}
        self.read_shops = {}                # chain -> the shops read

    def usual(self, chain):
        """{region: products with a price on the last day that has the chain}"""
        out = {}
        for r in ("coast", "inland"):
            if (chain, r) in self.tables:
                counts = (self.tables[chain, r].cents > 0).sum(axis=0)
                out[r] = int(counts[counts > 0][-1]) if counts.any() else 0
        return out

    @functools.cached_property
    def workers(self):
        """The chains of a day are read side by side, each in a process of its own."""
        return ProcessPoolExecutor(max_workers=os.cpu_count())

    def add(self, day, chains):
        """chains: {chain: what read_chain gives}. A chain that is not there gets an empty column."""
        for chain, (_, shops, _, chosen) in chains.items():
            self.shops[chain] = shops
            old = self.read_shops.get(chain, [])
            self.read_shops[chain] = old + [s for s in chosen if s not in old]
        for key in {(c, r) for c in chains for r in ("coast", "inland")} | set(self.tables):
            table = self.tables.setdefault(key, Table(cents=np.zeros((0, len(self.days)), np.int32)))
            prices, _, deps, _ = chains.get(key[0], ({}, None, {}, None))
            table.add(prices.get(key[1], {}), deps)
        self.days.append(day)

    def pack(self):
        state = json.dumps([[d.isoformat() for d in self.days], self.shops, self.read_shops]).encode()
        return [("", "", lzma.compress(state)), *((c, r, t.pack()) for (c, r), t in self.tables.items())]

    @classmethod
    def unpack(cls, packed):
        self = cls()
        for chain, region_, data in packed:
            if chain:
                self.tables[chain, region_] = Table.unpack(data)
            else:
                days, shops, self.read_shops = json.loads(lzma.decompress(data))
                self.days = [dt.date.fromisoformat(d) for d in days]
                self.shops.update(shops)
        return self

    def result(self):
        """[(day, region, kind, name, value)]: the change since the day before; for "gap" the gap itself."""
        step = {}                           # (region, chain, department) -> (change per day, weight)
        gap = {}
        for chain in sorted({c for c, _ in self.tables}):
            two = {r: self.tables[chain, r] for r in ("coast", "inland") if (chain, r) in self.tables}
            lines = {}
            for r, t in two.items():
                deps = np.array(t.deps)
                for dep in sorted(set(t.deps)):
                    v = np.diff(line(t.cents[deps == dep]), prepend=np.nan)
                    if not np.isnan(v).all():
                        lines[r, dep] = step[r, chain, dep] = (v, self.shops[chain][r])
            for dep in {d for _, d in lines}:
                both = [lines[r, dep] for r in two if (r, dep) in lines]
                step["all", chain, dep] = (mean(both), sum(w for _, w in both))
            if len(two) == 2:
                gap.update({(chain, dep): v for dep, v in self.gaps(two["coast"], two["inland"]).items()})
        out = []
        for r in REGIONS:
            mine = {(c, d): x for (rr, c, d), x in step.items() if rr == r}
            deps = {d: mean(x for (_, dd), x in mine.items() if dd == d) for d in sorted({d for _, d in mine})}
            for c in sorted({c for c, _ in mine}):
                out += self.rows(r, "chain", c, mean((v, 1) for (cc, _), (v, _) in mine.items() if cc == c))
            for d, v in deps.items():
                out += self.rows(r, "department", d, v)
            if deps:
                out += self.rows(r, "all", "", mean((v, 1) for v in deps.values()))
        deps = {d: mean((v, sum(self.shops[c].values())) for (c, dd), v in gap.items() if dd == d) for d in sorted({d for _, d in gap})}
        for c in sorted({c for c, _ in gap}):
            out += self.rows("gap", "chain", c, mean((v, 1) for (cc, _), v in gap.items() if cc == c))
        for d, v in deps.items():
            out += self.rows("gap", "department", d, v)
        if deps:
            out += self.rows("gap", "all", "", mean((v, 1) for v in deps.values()))
        return out

    @staticmethod
    def gaps(coast, inland):
        """{department: ln(coast / inland) per day}, on a day without the chain that of the day before."""
        common = [i for i in coast.pos if i in inland.pos]
        a = coast.cents[[coast.pos[i] for i in common]].astype(float)
        b = inland.cents[[inland.pos[i] for i in common]].astype(float)
        ok = (a > 0) & (b > 0)
        x = np.log(np.where(ok, a, 1) / np.where(ok, b, 1))
        ok &= np.abs(x) < math.log(TOO_MUCH)
        deps, out = np.array([coast.deps[coast.pos[i]] for i in common]), {}
        for dep in set(deps):
            n = ok[deps == dep].sum(axis=0)
            v = np.where(n >= ENOUGH, (x * ok)[deps == dep].sum(axis=0) / np.maximum(n, 1), np.nan)
            for t in range(1, len(v)):
                v[t] = v[t - 1] if np.isnan(v[t]) else v[t]
            if not np.isnan(v).all():
                out[str(dep)] = v
        return out

    def rows(self, region_, kind, name, values):
        return [(d, region_, kind, str(name), float(v)) for d, v in zip(self.days, values) if not np.isnan(v)]

    def read(self, day):
        t0, chains = time.time(), {}
        for chain, (got, trouble) in zip(CHAINS, self.workers.map(read_one, repeat(day), CHAINS, [self.read_shops.get(c, ()) for c in CHAINS], map(self.usual, CHAINS))):
            for x in trouble:
                print(f"  {x}")
            if got:
                chains[chain] = got
        if not chains:
            print(f"{day}: nothing could be read, left out")
            return False
        old = {c: set(x) for c, x in self.read_shops.items()}
        self.add(day, chains)
        print(f"{day}: {len(chains)} chains, " + ", ".join(
            f"{c} {len(p['coast']):,}/{len(p['inland']):,}" + (f" ({len(set(s) - old[c])} new shops)" if c in old and set(s) - old[c] else "")
            for c, (p, _, _, s) in sorted(chains.items())) + f" ({time.time() - t0:.0f} s)", flush=True)
        return True

    def print(self):
        found = self.result()
        total = defaultdict(float)
        for d, r, k, n, v in found:
            total[r, k, n] = v if r == "gap" else total[r, k, n] + v
        for (r, k, n), v in sorted(total.items(), key=lambda x: (x[0][0], x[0][1], -x[1])):
            print(f"  {r} {k} {n}: {math.exp(v) - 1:+.1%}")
        at = {(r, d): v for d, r, k, n, v in found if k == "all"}
        level = defaultdict(float)
        for d in self.days:
            for r in REGIONS:
                level[r] += at.get((r, d), 0)
            print(f"  {d}: " + ", ".join(f"{r} {math.exp(level[r]) - 1:+.2%}" for r in REGIONS) + f", coast dearer by {math.exp(at.get(('gap', d), 0)) - 1:+.2%}")
        # The same products on the first and the last day, compared directly: the line must be near it.
        for (chain, r), t in sorted(self.tables.items()):
            seen = np.flatnonzero((t.cents > 0).sum(axis=0) >= 200)
            if len(seen) > 1:
                a, b = t.cents[:, seen[0]], t.cents[:, seen[-1]]
                x = np.log(b[(a > 0) & (b > 0)] / a[(a > 0) & (b > 0)])
                x = x[np.abs(x) < math.log(TOO_MUCH)]
                print(f"  check {chain} {r}: {len(x):,} products known on {self.days[seen[0]]} and {self.days[seen[-1]]}: "
                      f"{math.exp(x.mean()) - 1:+.1%}, up {np.mean(x > 0.001):.0%}, down {np.mean(x < -0.001):.0%}")


def connect():
    import psycopg
    url = os.environ.get("DATABASE_URL") or sys.exit("Set DATABASE_URL")
    return psycopg.connect(url, prepare_threshold=None, autocommit=True)


def run(max_minutes):
    """Reading takes long, and the database hangs up on a connection that waits: so one connection to
    see what is there, and a new one to store the result."""
    t0 = time.time()
    with connect() as conn:
        row = conn.execute("SELECT data FROM price_index_memory WHERE chain = ''").fetchone()
        done = [dt.date.fromisoformat(d) for d in json.loads(lzma.decompress(row[0]))[0]] if row else []
        todo = [d for d in sample_days(dt.date.today() - dt.timedelta(days=1)) if not done or d > done[-1]]
        if not todo:
            print(f"price index: {len(done)} days up to {done[-1]}, nothing new to read")
            return
        index = Index.unpack(conn.execute("SELECT chain, region, data FROM price_index_memory").fetchall()) if done else Index()
    for i, d in enumerate(todo, 1):
        late = (time.time() - t0) / 60 > max_minutes
        if not late:
            index.read(d)
        if late or i == len(todo) or i % 10 == 0:       # what is read stays, also when a later day fails
            store(index)
        if late:
            print("out of time; the rest is read next time")
            break
    index.print()


def store(index):
    rows_, packed = index.result(), index.pack()
    with connect() as conn, conn.transaction():
        cur = conn.cursor()
        cur.execute("DELETE FROM price_index_memory")
        cur.executemany("INSERT INTO price_index_memory (chain, region, data) VALUES (%s, %s, %s)", packed)
        cur.execute("DELETE FROM price_index")
        cur.executemany("INSERT INTO price_index (day, region, kind, name, change) VALUES (%s, %s, %s, %s, %s)", rows_)
    print(f"{len(index.days)} days: {len(rows_):,} rows and {sum(len(x[2]) for x in packed) / 1e6:.1f} MB of packed prices stored", flush=True)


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
            index.read(d)
        print(f"{sum(len(x[2]) for x in index.pack()) / 1e6:.1f} MB packed")
        index.print()
        return
    if a.command == "run":
        run(a.max_minutes)
    else:
        with connect() as conn:
            packed = conn.execute("SELECT chain, region, data FROM price_index_memory").fetchall()
        Index.unpack(packed).print()


if __name__ == "__main__":
    main()
