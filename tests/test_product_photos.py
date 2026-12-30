"""Reading the published product lists (no database or network needed)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from product_photos import our_gtin, photos_in  # noqa: E402

IMG = "https://images.openfoodfacts.org/images/products/385/"


class Lists(unittest.TestCase):
    def test_barcodes_as_ours(self):
        self.assertEqual(our_gtin("3850104047019"), "3850104047019")
        self.assertEqual(our_gtin("20267605"), "0000020267605")          # EAN-8
        self.assertEqual(our_gtin("0000020267605"), "0000020267605")
        self.assertEqual(our_gtin("03850104047019"), "3850104047019")
        self.assertEqual(our_gtin("13850104047016"), "13850104047016")
        for bad in ("", "0000000000000", "12345", "385010404701X", "123456789012345"):
            self.assertIsNone(our_gtin(bad))

    def test_only_wanted_products_with_a_photo_of_theirs(self):
        rows = ["code\turl\tproduct_name\timage_url\timage_small_url\tfat",
                f"3850104047019\tu\tKeks\t{IMG}a.400.jpg\t{IMG}a.200.jpg\t3",
                f"3850104047026\tu\tNot ours\t{IMG}b.jpg\t{IMG}b.jpg\t3",
                "20267605\tu\tNo photo\t\t\t3",
                "5901234123457\tu\tOther site\thttps://example.com/x.jpg\t\t3",
                "3850104047033\tcut off"]
        got = list(photos_in((r.encode() + b"\n" for r in rows), "openfoodfacts",
                             {"3850104047019", "0000020267605", "5901234123457", "3850104047033"}))
        self.assertEqual(got, [("3850104047019", "3850104047019", IMG + "a.400.jpg", IMG + "a.200.jpg")])

    def test_a_list_without_the_columns_is_refused(self):
        with self.assertRaises(ValueError):
            list(photos_in([b"<html>\n"], "openfoodfacts", set()))


if __name__ == "__main__":
    unittest.main()
