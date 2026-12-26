"""Names, categories, pack sizes and pack families (no database, no packages needed)."""
import os
import sys
import unittest
from collections import defaultdict

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import catalog as c  # noqa: E402
import match_products as m  # noqa: E402


def item(chain, name, brand="", code=None, n=0):
    return m.Item(n, chain, code, name, brand, "", "kom", "1")


class Categories(unittest.TestCase):
    def test_same_answer_in_any_row_order(self):
        """Two chains disagree about the pack: the size must not depend on how the rows come."""
        a, b = item("spar", "Rezanci Fini 375 g", n=1), item("konzum", "Rezanci Fini 380 g", n=2)
        a.product_id = b.product_id = 7
        vocab = m.SimilarVocab([a, b])
        one, two = (m.view(rows, lambda it: it.product_id, vocab)[1][7].size for rows in ([a, b], [b, a]))
        self.assertEqual(one, two)

    def test_names(self):
        for name, want in (
                ("Fini-Mini Noodles kokošji okus 5x75g", "juhe"), ("Rukavići za plivanje mickey", "igracke"), ("Rukavice Semperit M-8", "ciscenje"), ("Rukavice zimske muške", "odjeca"),
                ("Deli gumica banana 1K", "skola"), ("MLIJEKO TRAJNO 2,8% 1L", "mlijeko"), ("Mlijeko za tijelo 400 ml", "tijelo"),
                ("Gel za tuš čokolada", "tijelo"), ("Čokolada Milka 100g", "cokolada"), ("Hrana za mačke piletina", "macke"),
                ("Jogurt jagoda 150 g", "jogurt"), ("Jagoda 500 g", "voce"), ("Sladoled jagoda 1 l", "sladoled"), ("Vanilin šećer 10 g", "brasno"),
                ("Šećer kristal 1 kg", "secer"), ("Paprika crvena mljevena 50 g", "zacini"), ("Paprika babura", "povrce"), ("Čaj kamilica", "caj"),
                ("Deterdžent za suđe limun", "posude"), ("Deterdžent za rublje 3 l", "rublje"), ("Tuna u ulju 80 g", "riblje-konzerve"),
                ("Svježa jaja M 10/1", "jaja"), ("Pileća juha 60 g", "juhe"), ("Pileći file", "piletina"), ("LED pahuljice", "igracke"), ("Zobene pahuljice 500 g", "pahuljice"), ("Pivo svijetlo 0,5 l", "pivo")):
            self.assertEqual(c.category([item("spar", name)]), want, name)

    def test_words_that_mean_something_else(self):
        """Real names that once stood in the wrong department."""
        for name, want in (
                ("Kore za baklavu 400 g Rama", "smrznuta-jela"), ("Mix za salate 100g Natura Marjan voće", "orasasti"), ("Kiwi Go Blueberry ice 20 mg", "duhan"),
                ("Mirisni borić kokos Wunder baum", "alat"), ("Čokolada Milky Way 21,5g", "cokolada"), ("Zamjensko mlijeko Nan 2 800 g", "djecja-hrana"),
                ("Bat za meso drveni", "kuhinja"), ("Tomi Cat 400g teletina", "macke"), ("Lego Duplo vožnja do sladoleda", "igracke"), ("Riža sushi 500g", "riza"),
                ("Ulje za dvotaktne motore 100mL", "alat"), ("Brašno graham 1 kg", "brasno"), ("Štapići raka 250 g", "riba"), ("Servis za jelo 18 kom", "kuhinja"),
                ("Kuglice bijele tirkiz 12/1", "igracke"), ("Lučice u vinskom octu 300g", "konzerve"), ("Špinat briketi 450g", "smrznuto-povrce"),
                ("Hamburger rolani vac 1/2", "salame"), ("Kocke za potpalu 48/1", "alat"), ("Karte Uno Flex", "igracke"), ("Đurđica 40cm bijela", "vrt"),
                ("Svinjska lopatica", "meso"), ("Set svrdla za drvo", "alat"), ("Pasta Zara 500g", "tjestenina"), ("Tube i krakovi 400 g", "riba"), ("WC Net kruti ulošci lime 4x34 g", "ciscenje"), ("Marlenka kuglice 235G", "peciva"), ("Rose 0,75 l", "vino"), ("Tuš crijevo 150cm", "alat"), ("Rajčica pasirana 500g", "umaci"),
                ("Mini Bananko 120 g Kraš", "cokolada"), ("Suho grožđe Šafram 200 g", "orasasti"), ("Šljiva bez koštice sušena 500 g Marjan Voće", "orasasti"), ("Annyer Complete N54 kestenjasta", "kosa"),
                ("Adria lokum naranča 180 g", "bomboni"), ("Rogač mljeveni 200 g", "brasno"), ("Footbal mix yummy 400 g", "orasasti"), ("Badel prima brand 35% 1 l", "zestoka"), ("Badem jezgra 100g Natura", "orasasti"), ("Grašak 400 g SM Bakina kuhinja", "smrznuto-povrce"), ("Lignja pacifička kolutovi 400 g Frozy", "riba"),
                ("Tuna u maslinovom ulju 160 g", "riblje-konzerve"), ("Kreker croco pizza 100g", "grickalice"), ("Det Čarli kamilica 450ml", "posude"), ("Torta rođendanska 1000 g Ledo", "sladoled"),
                ("Hrana za mačke piletina 100 g", "macke"), ("Kukuruzna krupica 1kg", "brasno"), ("Štapići riblji panirani 300 g Ledo", "riba"), ("Jabuka crvena 2 kg", "voce"), ("Limun 500 g", "voce")):
            self.assertEqual(c.category([item("spar", name)]), want, name)

    def test_eggs_and_what_only_looks_like_them(self):
        for name in ("Jaja", "JAJA S BUDGET L 10/1", "Gala Jaja iz podnog uzgoja", "Jaja 30 kom"):
            self.assertEqual(c.category([item("spar", name)]), "jaja", name)
        for name in ("Jaja za oslikavanje 10/1", "Jaje za čaj s posudom", "Jaja u tubi zlatna 10/1", "Desert quark maxi jaje s igračkom 160 g", "Dekoracija za jaja 12/1", "Vafel s 32% svj. jaja", "OBUCI JAJE-TERMOSKUPLJAJUĆA FOLIJA 6/1"):
            self.assertNotEqual(c.category([item("spar", name)]), "jaja", name)


class Packs(unittest.TestCase):
    def test_sizes(self):
        for names, want in (
                (["Noodles 5x75g", "NOODLES 375G", "Noodles 5/1 75 g"], (("g", 375.0), 5)),
                (["Voda 6x1,5 l"], (("ml", 9000.0), 6)), (["Mlijeko 1 l"], (("ml", 1000.0), 1)),
                (["Juha 75 g x 5"], (("g", 375.0), 5)), (["Pivo 0,5 l", "Pivo 500ml"], (("ml", 500.0), 1))):
            _, size, pieces = c.pack_size([item("spar", n) for n in names])
            self.assertEqual((size[0], round(size[1], 1), pieces), (*want[0], want[1]), names)

    def families(self, *rows):
        items_of = defaultdict(list)
        for i, (key, chain, name, brand) in enumerate(rows):
            items_of[key].append(item(chain, name, brand, n=i))
        reps = {k: c.merged(v)[0] for k, v in items_of.items()}
        return c.families(reps, items_of)

    def test_single_and_multipack(self):
        f = self.families(("a", "konzum", "Fini-Mini Noodles kokošji okus 75 g", "Podravka"), ("b", "konzum", "Fini-Mini Noodles kokošji okus 5x75 g", "Podravka"),
                          ("c", "konzum", "Fini-Mini Noodles goveđi okus 75 g", "Podravka"), ("d", "konzum", "Fini-Mini Noodles goveđi okus 5x75 g", "Podravka"))
        self.assertEqual(f["a"], f["b"])
        self.assertEqual(f["c"], f["d"])
        self.assertNotEqual(f["a"], f["c"])

    def test_missing_flavour_is_no_witness(self):
        f = self.families(("a", "spar", "Juha instant 75 g", "Podravka"), ("b", "spar", "Juha instant 75 g", "Podravka"), ("c", "spar", "Juha instant 5x75 g", "Podravka"))
        self.assertEqual(f, {})

    def test_fat_is_not_size(self):
        self.assertEqual(self.families(("a", "spar", "Mlijeko 2,8% 1 l", "Dukat"), ("b", "spar", "Mlijeko 0,9% 0,5 l", "Dukat")), {})


class Names(unittest.TestCase):
    def test_whole_words_win(self):
        best = c.best_name_item([item("a", "In. juha pod. povrtni okus 375g", "Podravka", n=1), item("b", "Instant juha Podravka povrtni okus 375 g", "Podravka", n=2),
                                 item("c", "INST.JUHA POVRT.375G (16)", "Podravka", n=3)])
        self.assertEqual(best.id, 2)




class RealNames(unittest.TestCase):
    """Names from the chains' price lists that were in the wrong place once."""

    def test_the_main_word_decides(self):
        want = {"voce": ["JABUKA IDARED", "BANANA II KLASA", "KIWI 1 kg"], "povrce": ["RAJČICA ŠLJIVAR", "KRUMPIR 5 kg"],
                "sokovi": ["SOK ALOE VERA ANANAS 0,5 l", "SOK JUICY JABUKA NEKTAR 1L"], "kuhinja": ["TACNA DUNJA", "ŠALICE ZA KAVU S TANJURIĆIMA 6/1"],
                "tijelo": ["PASTA ZA PRANJE RUKU 1 kg"], "tjestenina": ["CETINA KRPICE BR.62 400g"], "kruh": ["KRUH LOVAČKI 500 g BABIĆ"],
                "riblje-konzerve": ["TUNA KOMADI U BILJNOM ULJU 185 G GIANA"], "meso": ["SVINJSKE KOŽICE", "JUNEĆI BIFTEK 250 g"],
                "slatki-namazi": ["MED KESTEN 400g MARCOM"], "secer": ["SOL MORSKA SITNA 5KG PVC SOLANA"], "vrt": ["SJEME BLITVA SREBRENOLISNA"],
                "juhe": ["JUHA U CASI SVINJETINA 62 G RAMEN AJINOMOTO"], "grickalice": ["TORTILJA ČIPS ORIGINAL 110g CHIO"], "caj": ["ČAJ MENTA LIST 80g"]}
        for code, names in want.items():
            for n in names:
                self.assertEqual(c.name_category(c.fold(n) + " "), code, n)
        for n in ("MLIJEKO NAKON SUNČANJA 400ML AMBRE SOLAIRE", "ROSAL LIP BALM MILK-HONEY 4,5 g", "BOJA ZA JAJA 5/1", "GRANA DEKORATIVNA 73cm"):
            self.assertNotIn(c.name_category(c.fold(n) + " "), ("mlijeko", "jaja", "sir"), n)


if __name__ == "__main__":
    unittest.main()
