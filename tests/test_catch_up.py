"""Which days a run loads, and which archive folders belong to a wanted chain."""
import datetime as dt
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import import_cijene as ic  # noqa: E402

D = dt.date


class DaysToLoad(unittest.TestCase):
    def test_normal_day(self):
        self.assertEqual(ic.days_to_load(D(2026, 12, 3), D(2026, 12, 4)), [D(2026, 12, 4)])

    def test_missed_days_oldest_first(self):
        days = ic.days_to_load(D(2026, 12, 4), D(2026, 12, 31))
        self.assertEqual((days[0], days[-1], len(days)), (D(2026, 12, 5), D(2026, 12, 31), 27))
        self.assertEqual(days, sorted(days))

    def test_same_day_again(self):
        self.assertEqual(ic.days_to_load(D(2026, 12, 4), D(2026, 12, 4)), [D(2026, 12, 4)])

    def test_empty_database_loads_one_day(self):
        self.assertEqual(ic.days_to_load(None, D(2026, 12, 4)), [D(2026, 12, 4)])


class ChainWanted(unittest.TestCase):
    def test_names(self):
        want = ic.split_list("KTC,Žabac,Trgovina Krk,Spar")
        for folder in ("ktc", "zabac", "trgovina-krk", "trgovina_krk", "spar"):
            self.assertTrue(ic.chain_wanted(folder, want), folder)
        for folder in ("eurospin", "ina", "krka", "eurospar"):
            self.assertFalse(ic.chain_wanted(folder, want), folder)

    def test_part_of_a_word_does_not_count(self):
        self.assertFalse(ic.chain_wanted("trgovina-krk", ["ina"]))
        self.assertTrue(ic.chain_wanted("trgovina-krk", ["krk"]))

    def test_empty_means_all(self):
        self.assertTrue(ic.chain_wanted("anything", []))


if __name__ == "__main__":
    unittest.main()
