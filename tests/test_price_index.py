"""The long price index, on a small made-up archive (no network or database)."""
import datetime as dt
import io
import math
import os
import sys
import unittest
import zipfile

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import price_index as pi  # noqa: E402

FOOD = [f"Mlijeko trajno {i}" for i in range(6)]


def archive(price):
    """price(store, product) -> text of the price, or None"""
    f = io.BytesIO()
    with zipfile.ZipFile(f, "w") as z:
        z.writestr("spar/stores.csv", "store_id,type,address,city,zipcode\n1,s,Riva 1,Split,21000\n2,s,\"Ilica 1, dvor\",Zagreb,10000\n3,s,X,Zagreb,\n")
        z.writestr("spar/products.csv", "product_id,barcode,name,brand,category,unit,quantity\n" +
                   "".join(f"{i},,{n},,,,\n" for i, n in enumerate(FOOD)) + "99,,Vijak 5 mm,,,,\n")
        lines = [f"{s},{p},{price(s, p)}\n" for s in (1, 2, 3) for p in [*range(6), 99] if price(s, p)]
        z.writestr("spar/prices.csv", "store_id,product_id,price,special_price\n" + "".join(lines))
    return zipfile.ZipFile(f)


def read(index, day, price):
    zf = archive(price)
    index.add(day, {"spar": pi.read_chain(zf, pi.ic.find_files(zf)["spar"], {})})
    return {(d, r, k, n): v for d, r, k, n, v in index.result()}


class LongIndex(unittest.TestCase):
    def test_days(self):
        d = pi.sample_days(dt.date(2025, 7, 20))
        self.assertEqual([x.isoformat() for x in d], ["2025-05-16", "2025-06-01", "2025-06-16", "2025-07-01", "2025-07-16"])
        self.assertEqual(pi.sample_days(dt.date(2026, 1, 1))[-1], dt.date(2026, 1, 1))

    def test_regions(self):
        self.assertEqual([pi.region(z) for z in ("21000", "HR-51000", "10000", "", "2100")], ["coast", "coast", "inland", None, None])

    def test_shops_stay_the_same(self):
        a = pi.pick({str(i): "coast" for i in range(100)})
        b = pi.pick({str(i): "coast" for i in range(100) if str(i) not in list(a)[:1]}, a)
        self.assertEqual(len(a), pi.STORES)
        self.assertEqual(len(set(a) & set(b)), pi.STORES - 1)
        # A chain that suddenly names a thousand shops: the ones read so far stay.
        self.assertEqual(set(pi.pick({str(i): "coast" for i in range(1000)}, a)), set(a))
        # Shops that were missing for a day come back before those that stood in for them.
        self.assertEqual(set(pi.pick({str(i): "coast" for i in range(100)}, [*a, *(s for s in b if s not in a)])), set(a))

    def test_changes(self):
        index = pi.Index()
        one, two, three = (dt.date(2026, 6, 1) + dt.timedelta(days=15 * i) for i in range(3))
        first = read(index, one, lambda s, p: "2.20," if s == 1 else "2.00,")
        self.assertAlmostEqual(first[one, "gap", "all", ""], math.log(1.1), 3)
        self.assertNotIn((one, "all", "all", ""), first)                    # nothing to compare with yet
        # The coast rises by 10 %. Inland, one product is on offer and one shows only the offer: neither counts.
        second = lambda s, p: "2.42," if s == 1 else {0: "2.00,1.50", 1: "1.40,1.40"}.get(p, "2.00,")  # noqa: E731
        got = read(index, two, second)
        self.assertAlmostEqual(got[two, "coast", "all", ""], math.log(1.1), 3)
        self.assertAlmostEqual(got[two, "inland", "all", ""], 0)
        self.assertAlmostEqual(got[two, "all", "all", ""], math.log(1.1) / 2, 3)    # as many shops on the coast as inland
        self.assertAlmostEqual(got[two, "coast", "chain", "spar"], got[two, "coast", "department", "Mliječno i jaja"])
        self.assertEqual({n for _, _, k, n in got if k == "department"}, {"Mliječno i jaja"})     # screws are no food
        third = read(index, three, lambda s, p: "2.42," if s == 1 else "2.20,")
        self.assertAlmostEqual(third[three, "inland", "all", ""], math.log(1.1), 2)
        # Packed and read back, everything is the same.
        again = pi.Index.unpack(index.pack())
        self.assertEqual({(d, r, k, n): v for d, r, k, n, v in again.result()}, third)
        self.assertEqual((again.days, again.read_shops, dict(again.shops)), (index.days, index.read_shops, dict(index.shops)))

    def test_no_drift(self):
        """Prices rise by 1 % a day and no more; but every day ten products are sold off at half price
        and vanish, and ten new ones come. Adding up the changes would show a fall."""
        days, cents = 30, np.zeros((400, 30), np.int32)
        for i in range(400):
            start, end = (0, days) if i < 100 else ((i - 100) // 10 - 8, (i - 100) // 10)
            for t in range(max(0, start), min(days, end)):
                cents[i, t] = round(1000 * 1.01 ** t * (0.5 if i >= 100 and t == end - 1 else 1))
        got = pi.line(cents)
        true = math.log(1.01) * (days - 1)
        ratio = np.log(np.where(cents > 0, cents, 1))
        added = sum((ratio[both, t] - ratio[both, t - 1]).mean() for t in range(1, days) if (both := (cents[:, t] > 0) & (cents[:, t - 1] > 0)).any())
        self.assertLess(added, 0)
        self.assertLess(abs(got[-1] - got[0] - true), 0.1)

    def test_days_without_a_chain(self):
        cents = np.array([[100, 0, 120, 120]] * 6, np.int32)
        self.assertTrue(np.allclose(pi.line(cents), [0, math.log(1.2) / 2, math.log(1.2), math.log(1.2)]))
        self.assertTrue(np.isnan(pi.line(cents[:4])).all())                 # too few products


if __name__ == "__main__":
    unittest.main()
