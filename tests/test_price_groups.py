"""Price groups over several days (no database, no packages needed).

  python -m unittest discover -s tests
"""
import os
import random
import sys
import unittest
from collections import Counter, defaultdict

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import import_cijene as ic  # noqa: E402


def row(price, available=None):
    return (f"{price:.2f}", None, None, None, None, None, None, available)


class Chain:
    """A made-up chain: `lists` shared price lists, and in every store a share of products
    (`own`) that the store prices by itself. Each day about 1 % of the prices change."""

    def __init__(self, stores, products, lists=1, own=0.0, seed=1):
        self.r = random.Random(seed)
        self.lists = [[self.r.uniform(1, 20) for _ in range(products)] for _ in range(lists)]
        self.list_of = {f"s{n}": n % lists for n in range(stores)}
        self.own = {s: {i: self.r.uniform(1, 20) for i in range(products) if self.r.random() < own}
                    for s in self.list_of}

    def day(self):
        for prices in self.lists + list(self.own.values()):
            keys = sorted(prices) if isinstance(prices, dict) else range(len(prices))
            for i in self.r.sample(list(keys), len(keys) // 100):
                prices[i] *= self.r.uniform(0.9, 1.1)
        return {s: {f"i{i}": row(self.own[s].get(i, p)) for i, p in enumerate(self.lists[n])}
                for s, n in self.list_of.items()}


class Database:
    """Keeps what load_chain() keeps: each store's group id, group prices and exceptions."""

    def __init__(self):
        self.group_of, self.group_prices, self.exceptions, self.next_id = {}, {}, {}, 1

    def price(self, store, item):
        """What the store_prices view would show."""
        return self.exceptions.get((store, item)) or self.group_prices[self.group_of[store], item]

    def load(self, store_prices):
        previous = {s: self.group_of.get(s) for s in store_prices}
        usual = defaultdict(dict)
        for (g, i), t in self.group_prices.items():
            usual[g][i] = t[:ic.AVAIL]
        absent = Counter(g for s, g in self.group_of.items() if s not in store_prices)
        assigned, gp, exc = ic.choose_arrangement(
            store_prices, ic.assign_groups(store_prices, previous), previous, usual, absent)
        ids = {}
        for g in gp:
            ids[g] = g
            if isinstance(g, tuple):
                ids[g] = self.next_id
                self.next_id += 1
        unav = ic.unavailable(store_prices)
        for s, items in store_prices.items():
            for i, t in items.items():
                assert ic.compare_key(ic.rebuild(s, i, assigned, gp, exc, unav)) == ic.compare_key(t)
        new = {(ids[g], i): t for g, prices in gp.items() for i, t in prices.items()}
        history = sum(1 for k, t in new.items()
                      if k not in self.group_prices or self.group_prices[k][:3] != t[:3])
        moved = sum(1 for s in store_prices if self.group_of.get(s) != ids[assigned[s]])
        self.group_of.update({s: ids[assigned[s]] for s in store_prices})
        kept = {k: t for k, t in self.group_prices.items() if k[0] in absent}
        self.group_prices = {**kept, **new}
        self.exceptions = {k: t for k, t in self.exceptions.items() if k[0] not in store_prices}
        self.exceptions.update(exc)
        return {"ids": set(ids.values()), "history": history, "moved": moved,
                "rows": ic.stored_rows(gp, exc)}


class GroupsOverDays(unittest.TestCase):
    def assert_steady(self, chain, products, days=6):
        db = Database()
        first = db.load(chain.day())
        for n in range(2, days + 1):
            got = db.load(chain.day())
            self.assertEqual(got["ids"], first["ids"], f"day {n}: the price groups got new ids")
            self.assertEqual(got["moved"], 0, f"day {n}: stores moved to another group")
            self.assertLess(got["history"], 0.1 * products * len(first["ids"]),
                            f"day {n}: far more history rows than prices that changed")

    def test_every_store_differs(self):
        """Like Plodine: no two stores share a price list, so all stores share one group."""
        self.assert_steady(Chain(stores=30, products=600, own=0.10), 600)

    def test_two_price_lists(self):
        self.assert_steady(Chain(stores=30, products=600, lists=2), 600)

    def test_two_lists_and_odd_stores(self):
        """Two big lists, and seven stores that each price a tenth of the products themselves."""
        chain = Chain(stores=60, products=600, lists=2)
        for n in range(7):
            chain.own[f"s{n}"] = {i: chain.r.uniform(1, 20) for i in range(n, 600, 10)}
        self.assert_steady(chain, 600)

    def test_first_run_after_the_old_arrangement(self):
        """The live database holds one group per odd store. The first run may merge them, but
        the merged group must take over an id that exists, and then stay as it is."""
        chain = Chain(stores=30, products=600, own=0.10)
        db = Database()
        db.group_of = {s: n for n, s in enumerate(chain.list_of, 1)}
        db.next_id = 100
        first = db.load(chain.day())
        self.assertEqual(len(first["ids"]), 1)
        self.assertLess(max(first["ids"]), 100)
        self.assertEqual(db.load(chain.day())["ids"], first["ids"])

    def test_store_that_changes_price_list_moves(self):
        """A store that switches to the other list still moves to that list's group."""
        chain = Chain(stores=30, products=600, lists=2)
        db = Database()
        db.load(chain.day())
        chain.list_of["s0"] = 1
        got = db.load(chain.day())
        self.assertEqual(got["moved"], 1)
        self.assertEqual(db.group_of["s0"], db.group_of["s1"])

    def test_new_store_joins_without_new_group(self):
        chain = Chain(stores=30, products=600, own=0.10)
        db = Database()
        first = db.load(chain.day())
        chain.list_of["s99"] = 0
        chain.own["s99"] = {i: chain.r.uniform(1, 20) for i in range(0, 600, 9)}
        got = db.load(chain.day())
        self.assertEqual(got["ids"], first["ids"])

    def test_missing_stores_keep_their_prices(self):
        """29 Nov 2026: the archive held 1 of Kaufland's 53 stores. That one store's own prices
        must not become the prices of the 52 stores that are missing."""
        chain = Chain(stores=30, products=600, own=0.10)
        db = Database()
        db.load(chain.day())
        before = {(s, i): db.price(s, i) for s in chain.list_of for i in ("i1", "i50", "i99", "i500")}
        for present in (["s3"], [f"s{n}" for n in range(12)]):
            full = chain.day()
            db.load({s: full[s] for s in present})
            for (s, i), t in before.items():
                if s not in present:
                    self.assertEqual(db.price(s, i)[:3], t[:3], f"{s} {i} changed while missing")

    def test_most_stores_present_follow_a_change(self):
        """When nearly all stores are there and nobody has the old price any more, it changed."""
        chain = Chain(stores=30, products=600)
        db = Database()
        db.load(chain.day())
        chain.lists[0][7] = 99.0
        full = chain.day()
        db.load({s: p for s, p in full.items() if s not in ("s0", "s1")})
        self.assertEqual(db.price("s5", "i7")[0], full["s5"]["i7"][0])
        self.assertEqual(len(db.exceptions), 0)

    def test_first_day_keeps_the_fewest_rows(self):
        prices = Chain(stores=30, products=600, own=0.10).day()
        found = ic.assign_groups(prices, {})
        rows = ic.stored_rows(*ic.group_prices_and_exceptions(prices, found))
        self.assertLess(Database().load(prices)["rows"], rows / 2)

    def test_same_price_in_many_stores_is_one_variant(self):
        """Half the stores charge another price for 60 products: 60 variants, not 900 rows."""
        chain = Chain(stores=30, products=600)
        for n in range(0, 28, 2):
            chain.own[f"s{n}"] = {i: 50.0 for i in range(60)}
        prices = {s: {f"i{i}": row(chain.own[s].get(i, p)) for i, p in enumerate(chain.lists[0])}
                  for s in chain.list_of}
        everyone = {s: "g" for s in prices}
        gp, exc = ic.group_prices_and_exceptions(prices, everyone)
        found = ic.variants(exc)
        self.assertEqual((len(exc), len(found)), (14 * 60, 60))
        self.assertEqual({(s, i) for (i, _), (_, stores) in found.items() for s in stores}, set(exc))


class ProductLists(unittest.TestCase):
    def test_bits(self):
        """Bit n is counted the way PostgreSQL's get_bit() does: from the low end of each byte."""
        self.assertIsNone(ic.to_bits([]))
        self.assertEqual(ic.to_bits([0]), b"\x01")
        self.assertEqual(ic.to_bits([9, 0, 7]), b"\x81\x02")
        self.assertIsNone(ic.fingerprint(None))


if __name__ == "__main__":
    unittest.main()
