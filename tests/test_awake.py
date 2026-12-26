"""The connection is asked something now and then while Python works out something long."""
import time
import unittest

from match_products import awake


class Conn:
    def __init__(self, fail=False):
        self.asked, self.fail = 0, fail

    def execute(self, _):
        self.asked += 1
        if self.fail:
            raise OSError("gone")


class Awake(unittest.TestCase):
    def test_asks_during_the_work_and_stops_after(self):
        c = Conn()
        with awake(c, every=0.01):
            time.sleep(0.2)
        n = c.asked
        self.assertGreater(n, 2)
        time.sleep(0.05)
        self.assertEqual(c.asked, n)

    def test_short_work_asks_nothing(self):
        c = Conn()
        with awake(c):
            pass
        self.assertEqual(c.asked, 0)

    def test_a_lost_connection_does_not_stop_the_work(self):
        c = Conn(fail=True)
        with awake(c, every=0.01):
            time.sleep(0.05)
        self.assertEqual(c.asked, 1)


if __name__ == "__main__":
    unittest.main()
