"""Quick tests of the shop address lookup, without the network."""
import unittest
from unittest import mock

import geocode_stores as g


def hit(lon, postcode, kind, **details):
    return {"lon": str(lon), "lat": "45.8", "addresstype": kind, "address": {"postcode": postcode, **details}}


class Town(unittest.TestCase):
    def test_a_village_before_a_quarter_of_the_same_name(self):
        hits = [hit(15.97, "10000", "suburb"), hit(16.48, "10340", "village")]
        self.assertEqual(g.best_town(hits, "10345")["lon"], "16.48")

    def test_the_right_postcode_first_and_other_regions_never(self):
        hits = [hit(1, "10000", "village"), hit(2, "10360", "suburb"), hit(3, "21000", "town")]
        self.assertEqual(g.best_town(hits, "10360")["lon"], "2")
        self.assertIsNone(g.best_town(hits[2:], "10360"))

    def test_a_house_number_in_a_village_without_streets(self):
        asked = []

        def search(params, ua, limit=1):
            asked.append(params)
            if params.get("city") == "Gradec" and "street" not in params:
                return [hit(15.97, "10000", "suburb"), hit(16.48, "10340", "village")]
            return []
        with mock.patch.object(g, "search", search):
            self.assertEqual(g.find("Gradec 134", "Gradec", "10345", "test"), (16.48, 45.8, "town"))
        self.assertFalse([p for p in asked if p.get("street") == "Gradec"])


if __name__ == "__main__":
    unittest.main()
