"""Rules for matching products across chains (no database, no packages needed)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import import_cijene as ic  # noqa: E402
import match_products as m  # noqa: E402


def item(chain, name, brand="", unit="kom", qty="1", n=0):
    return m.Item(n, chain, None, name, brand, "", unit, qty)


class NewChains(unittest.TestCase):
    def test_sizes(self):
        for unit, qty, want in (("kg", "1", (True, None)), ("kg", "", (True, None)),
                                ("kg", "0,5", (False, ("g", 500.0))), ("l", "1.5", (False, ("ml", 1500.0))),
                                ("g", "250", (False, ("g", 250.0))), ("kom", "0.75 l", (False, ("ml", 750.0))),
                                ("kom", "0.3", (False, None)), ("", "", (False, None))):
            self.assertEqual(m.size_from_fields("tommy", unit, qty), want, (unit, qty))

    def test_size_with_free_extra(self):
        from match_products import size_from_name
        self.assertEqual(size_from_name("nutella 750 g + 75 g gratis"), ("g", 825.0))
        self.assertEqual(size_from_name("nutella 450 g+50 g gratis"), ("g", 500.0))
        self.assertEqual(size_from_name("sok 1l+0,5l gratis"), ("ml", 1500.0))
        self.assertEqual(size_from_name("kava 100 g + salica gratis"), ("g", 100.0))

    def test_own_brands(self):
        self.assertTrue(item("ktc", "Mlijeko 1 l", "KTC").private)
        self.assertFalse(item("dukat", "Mlijeko 1 l", "Dukat").private)
        self.assertFalse(item("pivac", "Kobasica 400 g", "Pivac").private)
        self.assertTrue(item("kaufland", "Mlijeko 1 l", "K-Classic").private)

    def test_names(self):
        for folder, name in (("ktc", "KTC"), ("zabac", "Žabac"), ("trgovina-krk", "Trgovina Krk"),
                             ("tommy", "Tommy"), ("konzum", "Konzum"), ("new_chain", "New Chain")):
            self.assertEqual(ic.chain_name(folder), name)


class SimilarGroups(unittest.TestCase):
    """Pairs found wrong (or missed) when 60 similar groups were checked by hand."""

    def groups(self, *items, price=None, chains=None):
        """Group items the way the daily job does. price: {n: price per unit}; default all equal."""
        items = [item(n=n, **i) for n, i in enumerate(items)]
        # Words count only when two chains use them, so give every word a second chain,
        # except words written in CAPITALS here: those belong to one chain.
        reps = {i.id: i for i in items}
        other = [m.Item(1000 + i.id, "lidl", None, " ".join(w for w in i.name.split() if not w.isupper()),
                        "", "", "kom", "1") for i in items]
        g, proposals, _ = m.build_similar(
            reps, m.SimilarVocab(items + other), chains_of={i.id: (chains or {}).get(i.id) or {i.chain} for i in items},
            unit_price=price or {i.id: 1.0 for i in items})
        return g

    def together(self, a, b, brand_a="", brand_b="", price=None, **kw):
        g = self.groups({"chain": "spar", "name": a, "brand": brand_a, **kw},
                        {"chain": "konzum", "name": b, "brand": brand_b, **kw}, price=price)
        return 0 in g and g.get(0) == g.get(1)

    def test_bare_names_among_many_longer_ones(self):
        many = [{"chain": "tommy", "name": f"krumpir {chr(97 + i // 26)}{chr(97 + i % 26)}orta", "unit": "kg", "qty": ""} for i in range(100)]
        bare = [{"chain": c, "name": n, "unit": "kg", "qty": ""} for c, n in (("ktc", "Krumpir"), ("lidl", "krumpir rinf"))]
        g = self.groups(*many, *bare, chains={i: {"spar", "konzum"} for i in range(100)},
                        price={i: 5.0 if i < 100 else 1.0 for i in range(102)})
        self.assertIn(100, g)
        self.assertEqual(g[100], g.get(101))

    def test_bulb_types(self):
        self.assertFalse(self.together("Auto žarulja H7 2 kom", "Auto žarulja H4 2 kom"))
        self.assertFalse(self.together("Auto žarulja H7 2 kom", "Auto žarulja 2 kom"))
        self.assertTrue(self.together("Auto žarulja H7 2 kom", "Auto žarulja h7 2 kom"))

    def test_bread_kinds(self):
        self.assertFalse(self.together("Kruh kukuruzni 500 g", "Kruh 500 g"))
        self.assertFalse(self.together("Kruh raženi 500 g", "Kruh pirov 500 g"))
        self.assertTrue(self.together("Kruh kukuruzni 500 g", "Kukuruzni kruh 500 g"))

    def test_lemon_and_cola(self):
        self.assertFalse(self.together("Gazirano piće lim. 1,5 l", "Gazirano piće cola 1,5 l"))
        self.assertTrue(self.together("Gazirano piće lim. 1,5 l", "Gazirano piće limun 1,5 l"))
        self.assertTrue(self.together("Pivo svijetlo lim. 0,5 l", "Pivo svijetlo 0,5 l"))  # a can

    def test_same_flavour_written_two_ways(self):
        self.assertTrue(self.together("Puding čok. 125 g", "Puding čokolada 125 g"))
        self.assertTrue(self.together("Jogurt jag. 150 g", "Jogurt jagoda 150 g"))

    def test_day_and_night_cream(self):
        self.assertFalse(self.together("Krema za lice dnevna 50 ml", "Krema za lice noćna 50 ml"))
        self.assertFalse(self.together("Krema za lice noćna 50 ml", "Krema za lice 50 ml"))

    def test_hair_colour_shades(self):
        self.assertFalse(self.together("Boja za kosu 5.3 100 ml", "Boja za kosu 100 ml"))
        self.assertFalse(self.together("Boja za kosu 5.3 100 ml", "Boja za kosu 7.1 100 ml"))

    def test_word_only_one_chain_uses(self):
        """A word only one chain uses may be an abbreviation or a different product: with a
        clearly different price it is a different product."""
        same, dear = {0: 1.0, 1: 1.1}, {0: 1.0, 1: 2.5}
        self.assertTrue(self.together("Banane", "Banane ECUADOR", unit="kg", price=same))
        self.assertFalse(self.together("Banane", "FRAPE Banane", unit="kg", price=dear))

    def test_barcode_read_as_pack_size(self):
        """A chain once published a barcode in the quantity field."""
        self.assertIsNone(m.Item(1, "spar", None, "Čaj kamilica", "", "", "g", "1915212000").size)
        self.assertEqual(m.Item(1, "spar", None, "Brašno 25 kg", "", "", "", "").size[1], 25000)

    def test_ordinary_pairs_still_match(self):
        for a, b in (("Mlijeko trajno 2,8% 1 l", "Trajno mlijeko 2,8% 1 l"),
                     ("Jaja razred M 10/1", "Jaja svježa M podni uzgoj 10/1"),
                     ("Brašno glatko T-550 1 kg", "Glatko brašno T550 1 kg"),
                     ("Šećer kristal 1 kg", "Šećer 1 kg"), ("Ulje suncokretovo 1 l", "Suncokretovo ulje 1 l")):
            self.assertTrue(self.together(a, b), (a, b))


if __name__ == "__main__":
    unittest.main()
