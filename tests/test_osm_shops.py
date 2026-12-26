"""Opening hours: joining stores with shops on the map (no database, no network needed)."""
import datetime as dt
import io
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import osm_shops as o  # noqa: E402

TODAY = dt.date(2026, 12, 27)
METRE = 1 / 111195      # degrees of latitude


def shop(name, north=0.0, hours=None, kind="supermarket", **tags):
    if hours:
        tags["opening_hours"] = hours
    return {"type": "node", "lat": 45.8 + north * METRE, "lon": 15.97, "tags": {"shop": kind, "name": name, **tags}}


def store(id, chain, north=0.0):
    return o.Place(chain, 45.8 + north * METRE, 15.97, id=id)


def matched(stores, *elements):
    return {i: p.hours for i, p in o.match(stores, [s for s in map(o.from_osm, elements) if s]).items()}


class Chains(unittest.TestCase):
    def test_names(self):
        for tags, want in (
                ({"name": "Konzum"}, "konzum"), ({"name": "INTERSPAR Zagreb"}, "spar"), ({"name": "Žabac"}, "zabac"),
                ({"name": "Trgovina Krk"}, "trgovina-krk"), ({"name": "Market", "operator": "Studenac d.o.o."}, "studenac"),
                ({"name": "Sparta"}, None), ({"name": "Lidl", "brand": "Kaufland"}, None), ({}, None)):
            self.assertEqual(o.chain_of({"shop": "supermarket", **tags}), want, tags)

    def test_kind_of_shop(self):
        self.assertIsNone(o.chain_of({"shop": "bakery", "name": "Kaufland"}))
        self.assertIsNone(o.chain_of({"shop": "butcher", "name": "Konzum"}))
        self.assertEqual(o.chain_of({"shop": "butcher", "name": "Pivac"}), "pivac")


class Matching(unittest.TestCase):
    H = "Mo-Sa 07:00-21:00; Su off"

    def test_near_and_far(self):
        self.assertEqual(matched([store(1, "lidl")], shop("Lidl", 140, self.H)), {1: self.H})
        self.assertEqual(matched([store(1, "lidl")], shop("Lidl", 160, self.H)), {})
        self.assertEqual(matched([store(1, "lidl")], shop("Kaufland", 5, self.H)), {})

    def test_not_sure(self):
        self.assertEqual(matched([store(1, "konzum")], shop("Konzum", -70, self.H), shop("Konzum", 70)), {})
        self.assertEqual(matched([store(1, "konzum"), store(2, "konzum", 100)], shop("Konzum", 50, self.H)), {})

    def test_drawn_twice(self):
        self.assertEqual(matched([store(1, "spar")], shop("Spar", 10), shop("Spar", 30, self.H)), {1: self.H})
        self.assertEqual(matched([store(1, "spar")], shop("Spar", 10, "24/7"), shop("Spar", 30, self.H)), {1: None})

    def test_building(self):
        way = {"type": "way", "center": {"lat": 45.8, "lon": 15.97}, "tags": {"shop": "supermarket", "name": "KTC", "opening_hours": self.H}}
        self.assertEqual(matched([store(1, "ktc")], way), {1: self.H})
        self.assertIsNone(o.from_osm({"type": "way", "tags": way["tags"]}))

    def test_long_value_is_skipped(self):
        self.assertIsNone(o.from_osm(shop("Lidl", 0, "Mo 07:00-21:00; " * 10)).hours)


def place(id, chain, address, city, zipcode, north=0.0, level="town"):
    return o.store_of((id, chain, 45.8 + north * METRE, 15.97, None, None, address, city, zipcode, level))


class ByAddress(unittest.TestCase):
    H = "Mo-Sa 07:00-21:00"

    def at(self, street, number, city="", north=0.0, name="Tommy", hours=H):
        tags = {"addr:street": street, "addr:housenumber": number, "addr:city": city}
        return shop(name, north, hours, **{k: v for k, v in tags.items() if v})

    def test_address_parts(self):
        for text, want in (("Ul. Ante Starčevića 12/A", ("ante starcevica", "12a")), ("A. Starčevića 12 a", ("starcevica", "12a")),
                           ("Gradec 134", ("gradec", "134")), ("Trg bana Jelačića bb", ("trg bana jelacica", "")), ("", ("", ""))):
            self.assertEqual(o.address_parts(text), want, text)

    def test_same_address(self):
        s = place(1, "tommy", "A. Starčevića 12", "SPLIT", "21000")
        self.assertEqual(matched([s], self.at("Ulica Ante Starčevića", "12", "Split", 4000)), {1: self.H})
        self.assertEqual(matched([s], self.at("Ulica Ante Starčevića", "14", "Split", 400)), {})
        self.assertEqual(matched([s], self.at("Ulica Ante Starčevića", "12", "Solin", 400)), {})
        self.assertEqual(matched([s], self.at("Ulica Ante Starčevića", "12", "", 9000)), {})

    def test_only_shop_of_the_town(self):
        s = place(1, "studenac", "Obala 3", "Postira", "21410")
        one, two = shop("Studenac", 900, self.H), shop("Studenac", -900, self.H)
        self.assertEqual(matched([s], one), {1: self.H})
        self.assertEqual(matched([s], one, two), {})
        self.assertEqual(matched([s, place(2, "studenac", "Riva 1", "Postira", "21410")], one), {})
        # The other store of the town has its own shop on the map already.
        other = place(3, "studenac", "Riva 1", "Postira", "21410", 3000, "address")
        self.assertEqual(matched([s, other], one, shop("Studenac", 3005, "24/7")), {1: self.H, 3: "24/7"})
        self.assertEqual(matched([s], self.at("Vukovarska", "9", "", 900, "Studenac")), {})

    def test_exact_place(self):
        s = [place(1, "tommy", "Riva 1", "Bol", "21420"), place(2, "lidl", "Put 2", "Knin", "22300", level="address")]
        found = {1: o.Place("tommy", 45.9, 16.0), 2: o.Place("lidl", 45.9, 16.0)}
        self.assertEqual(o.better_places(s, found), [(1, 16.0, 45.9)])


class Changes(unittest.TestCase):
    def test_only_what_changed(self):
        found = {i: o.Place("lidl", 0, 0, h) for i, h in ((1, "a"), (2, "b"), (3, "c"), (4, None), (6, "f"))}
        week, month = TODAY - dt.timedelta(days=7), TODAY - dt.timedelta(days=28)
        rows = [(1, None, None), (2, "b", week), (3, "old", week), (4, "kept", month), (5, "kept", month), (6, "f", month)]
        self.assertEqual(o.changes(rows, found, TODAY), [(1, "a"), (3, "c"), (6, "f")])


class Service(unittest.TestCase):
    def test_asks_twice_at_most(self):
        asked, slept = [], []

        def down(req, timeout):
            asked.append(req)
            raise OSError("busy")
        with self.assertRaises(OSError):
            o.fetch("cijene-demo", down, slept.append)
        self.assertEqual((len(asked), slept), (2, [o.RETRY_AFTER]))
        self.assertEqual(asked[0].get_header("User-agent"), "cijene-demo")

    def test_answer(self):
        answer = {"elements": [shop("Lidl")]}
        self.assertEqual(o.fetch("x", lambda req, timeout: io.BytesIO(json.dumps(answer).encode())), answer)
        self.assertEqual(len(o.check_answer(answer, 1)), 1)
        for bad in (answer, {"elements": answer["elements"] * 2000, "remark": "runtime error: timed out"}):
            with self.assertRaises(ValueError):
                o.check_answer(bad)


if __name__ == "__main__":
    unittest.main()
