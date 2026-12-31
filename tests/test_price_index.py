"""The long price index, on a small made-up archive (no network or database)."""
import datetime as dt
import io
import math
import os
import sys
import unittest
import zipfile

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
    return index.add(day, {"spar": pi.read_chain(zf, pi.ic.find_files(zf)["spar"], index.departments)})


class LongIndex(unittest.TestCase):
    def test_days(self):
        d = pi.sample_days(dt.date(2025, 7, 20))
        self.assertEqual([x.isoformat() for x in d], ["2025-05-16", "2025-06-01", "2025-06-16", "2025-07-01", "2025-07-16"])
        self.assertEqual(pi.sample_days(dt.date(2026, 1, 1))[-1], dt.date(2026, 1, 1))

    def test_regions(self):
        self.assertEqual([pi.region(z) for z in ("21000", "HR-51000", "10000", "", "2100")], ["coast", "coast", "inland", None, None])

    def test_shops_stay_the_same(self):
        a = pi.pick({str(i): "coast" for i in range(100)})
        b = pi.pick({str(i): "coast" for i in range(100) if str(i) not in list(a)[:1]})
        self.assertEqual(len(a), pi.STORES)
        self.assertEqual(len(set(a) & set(b)), pi.STORES - 1)

    def test_changes(self):
        index = pi.Index()
        day = dt.date(2026, 6, 1)
        first = {(r, k, n): v for r, k, n, v in read(index, day, lambda s, p: "2.20," if s == 1 else "2.00,")}
        self.assertAlmostEqual(first["gap", "all", ""], math.log(1.1))
        self.assertNotIn(("all", "all", ""), first)                         # nothing to compare with yet
        # The coast rises by 10 %. Inland, one product is on offer and one shows only the offer: neither counts.
        second = lambda s, p: "2.42," if s == 1 else {0: "2.00,1.50", 1: "1.40,1.40"}.get(p, "2.00,")  # noqa: E731
        got = {(r, k, n): v for r, k, n, v in read(index, day + dt.timedelta(days=15), second)}
        self.assertAlmostEqual(got["coast", "all", ""], math.log(1.1))
        self.assertAlmostEqual(got["inland", "all", ""], 0)
        self.assertAlmostEqual(got["coast", "chain", "spar"], got["coast", "department", "Mliječno i jaja"])
        self.assertEqual({n for _, k, n in got if k == "department"}, {"Mliječno i jaja"})    # screws are no food
        # The product whose regular price was unknown is compared with its last known one.
        third = {(r, k, n): v for r, k, n, v in read(index, day + dt.timedelta(days=30), lambda s, p: "2.42," if s == 1 else "2.20,")}
        self.assertAlmostEqual(third["inland", "all", ""], math.log(1.1))


if __name__ == "__main__":
    unittest.main()
