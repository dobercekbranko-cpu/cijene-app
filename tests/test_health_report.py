"""When a chain that sends fewer files counts as a problem (no database needed)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from health_report import fall  # noqa: E402

FULL = (118, 630_000)


class Fall(unittest.TestCase):
    def test_a_normal_day(self):
        self.assertEqual(fall((117, 625_000), [FULL, FULL]), (None, 0))
        self.assertEqual(fall((130, 700_000), [FULL]), (None, 0))

    def test_half_of_the_files_for_a_day(self):
        text, loads = fall((65, 349_000), [FULL, FULL])
        self.assertEqual(loads, 1)
        self.assertIn("65 stores instead of 118 (-45%)", text)
        self.assertIn("349,000 store prices", text)

    def test_the_day_after_is_normal_again(self):
        self.assertEqual(fall(FULL, [(65, 349_000), FULL]), (None, 0))

    def test_counts_the_loads_in_a_row(self):
        low = (60, 300_000)
        self.assertEqual(fall(low, [low, FULL])[1], 2)
        self.assertEqual(fall(low, [low, low, FULL])[1], 3)
        self.assertEqual(fall(low, [low, FULL, low, FULL])[1], 2)

    def test_only_the_prices_fell(self):
        text, loads = fall((118, 100_000), [FULL])
        self.assertEqual((loads, "stores instead" in text), (1, False))

    def test_first_loads_and_empty_numbers(self):
        self.assertEqual(fall((5, 100), [(0, 0)]), (None, 0))
        self.assertEqual(fall((None, None), [(None, None)]), (None, 0))
        self.assertEqual(fall((0, 0), [FULL])[1], 1)


if __name__ == "__main__":
    unittest.main()
