"""Dates and titles of the chains' leaflets (no network)."""
import datetime as dt
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import leaflets  # noqa: E402
from leaflets import dates, month_of, title  # noqa: E402

TODAY = dt.date(2026, 12, 30)
D = dt.date


class Reading(unittest.TestCase):
    def test_dates(self):
        for text, want in {
            "Katalog 28.12. - 4. 1.": (D(2026, 12, 28), D(2027, 1, 4)),
            "27.12.2026 - 01.01.2027_Kaufland": (D(2026, 12, 27), D(2027, 1, 1)),
            "Vrijedi od 28. 12. 2026. do 05. 01. 2027.": (D(2026, 12, 28), D(2027, 1, 5)),
            "Od ponedjeljka 28. do utorka 5. 1. 2027.": (D(2026, 12, 28), D(2027, 1, 5)),
            "Od ponedjeljka 4. do utorka 12. 1. 2027.": (D(2027, 1, 4), D(2027, 1, 12)),
            "Ponuda vrijedi od 30. prosinca 2026. do 05. siječnja 2027.": (D(2026, 12, 30), D(2027, 1, 5)),
            "Lidlova ponuda od 28.12. do 2.1.": (D(2026, 12, 28), D(2027, 1, 2)),
            "KATALOG 52 - A4x32 - 27.12.-31.12.2026": (D(2026, 12, 27), D(2026, 12, 31)),
            "Traje od 23.12. do 4.1.": (D(2026, 12, 23), D(2027, 1, 4)),
            "30.12. - 05.01.2026.": (D(2025, 12, 30), D(2026, 1, 5)),
            "Tjedna akcija vrijedi od 28. prosinca 2026. do 2. siječnja 2027.": (D(2026, 12, 28), D(2027, 1, 2)),
            "Od 1. lipnja do 15. srpnja 2026.": (D(2026, 6, 1), D(2026, 7, 15)),
            "31.2. - 40.3.": None,
            "bez datuma": None,
        }.items():
            self.assertEqual(dates(text, TODAY), want, text)

    def test_months(self):
        self.assertEqual(month_of("/images/docs/katalog2026_12/index.html"), D(2026, 12, 31))
        self.assertEqual(month_of("/katalog/katalog-bure-prosinac-2026"), D(2026, 12, 31))
        self.assertEqual(month_of("/katalog/katalog-bure-veljaca-2028"), D(2028, 2, 29))
        self.assertEqual(month_of("/x/2026-13"), None)
        self.assertEqual(month_of("/katalog/letak"), None)

    def test_no_banners(self):
        """Stridon shows the same advertisements above every leaflet: they are no pages of it."""
        img = lambda n: f'<img src="https://stridon.hr/lib/plugins/thumb.php?src=https://stridon.hr/upload_data/site_photos/{n}.jpg&w=9" />'  # noqa: E731
        home = '<p>Tjedna akcija vrijedi od 28. prosinca 2026. do 2. sije\u010dnja 2027.</p> <a href="hr/katalog/1"'
        inner = f'<ul class="bxslider"> <li> {img("banner")} </li> </ul> <div>{img("str1")} {img("str2")} {img("str1")}</div>'
        with mock.patch("leaflets.page", lambda url: (url, home if url.endswith("/hr/") else inner)):
            found = list(leaflets.stridon(TODAY))
        self.assertEqual([[p.split("/")[-1] for p in x["pictures"]] for x in found], [["str1.jpg", "str2.jpg"]])

    def test_titles(self):
        self.assertEqual(title("KATALOG 52 - A4x32 - 27.12.-31.12.2026"), "Katalog 52")
        self.assertEqual(title("Katalog Selekcija okusa- 26.11.-31.12.2026."), "Katalog Selekcija okusa")
        self.assertEqual(title("Katalog <br> 28.12. - 4. 1. "), "Katalog")
        self.assertEqual(title("Blagdanska ponuda od 28.12."), "Blagdanska ponuda")
        self.assertEqual(title("Vrijedi od ponedjeljka, 4.1."), "Vrijedi od ponedjeljka")
        self.assertEqual(title("Plakat 14 dana vrijedi od 18. do 31. prosinca 2026."), "Plakat 14 dana")
        self.assertEqual(title(""), "Katalog")


if __name__ == "__main__":
    unittest.main()
