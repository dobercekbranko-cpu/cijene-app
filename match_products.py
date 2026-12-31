#!/usr/bin/env python3
"""Match the chains' products to one shared product list (table products).

  python match_products.py run [--rematch-all]           match new or changed chain_items (DATABASE_URL)
  python match_products.py review                         list open review proposals
  python match_products.py review --accept 12 15          accept proposals 12 and 15
  python match_products.py review --reject 13             reject proposal 13 (never proposed again)
  python match_products.py stats                          counts and table sizes
  python match_products.py evaluate DIR                   calibrate on products.csv files (no database)
  python match_products.py sample DIR [--n 60]            print name matches to check by hand (no database)

DIR holds <chain>.csv copies of the archive's products.csv files (konzum.csv, spar.csv, ...).

How products are matched (see schema.sql, section "Products"):
1. Same real barcode (GTIN) = same product. Barcodes are normalised (12-digit UPC and 8-digit
   EAN padded to 13 digits) and checked with their check digit. In-store codes are never
   shared: 4-7 digit codes, 13-digit codes starting with 2 (weighed goods labels) and
   8-digit codes starting with 0 or 2 (Lidl's own short codes).
2. Products without a usable barcode are compared by name, brand and size. Hard rules: sizes
   must be equal (pack total, within 1.5%) or both sold per kg; brands must not contradict;
   numbers in the name (fat %, sizes like 30/40) must agree. The name score is a soft token
   match that understands abbreviations (Spar writes "SRE.ZA ČIŠČ.PERIL."). Matches scoring
   at least AUTO_ACCEPT are stored; REVIEW_MIN..AUTO_ACCEPT go to product_match_review.
   Two items that both have different real barcodes are never merged automatically.
3. Chain own brands (K-Plus, S-Budget, K-Classic, Lidl brands...) and unbranded fresh food
   never join another chain's product by name; they meet other chains' products only in
   similar-product groups (5).
4. Weighed goods (sold per kg) are flagged sold_by_weight; compare their unit price per kg.
Only items that are new or changed since the last run are matched (chain_items.match_hash).
"""
import argparse
import csv
import datetime as dt
import os
import re
import sys
import threading
import unicodedata
import zlib
from collections import Counter, defaultdict

import catalog
from import_cijene import fetch_packed

MATCH_VERSION = "2"   # bump to rematch everything after changing the rules
AUTO_ACCEPT = 0.90    # name score from which a name match is stored (measured, see evaluate)
REVIEW_MIN = 0.75     # name score from which a proposal goes to the review table
WRONG_STRICT_ONLY = os.environ.get("STRICT_EXAMPLES") == "1"
MAX_PROPOSALS = 5000  # review rows written per run at most (keeps the table small)

# ---------------------------------------------------------------- text helpers


def fold(s):
    s = (s or "").lower().replace("đ", "d")
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def norm_brand(b):
    b = re.sub(r"[^a-z0-9]", "", fold(b))
    return None if b in ("", "ostalo", "nn", "bezbrenda", "nobrand", "razno") else b


# ---------------------------------------------------------------- barcodes


def gtin(code):
    """Normalised shareable barcode, or None for in-store / invalid codes."""
    c = (code or "").strip()
    if not c.isdigit() or len(c) not in (8, 12, 13, 14):
        return None
    if len(c) == 8 and c[0] in "02":
        return None
    digits = [int(d) for d in c]
    check = (10 - sum(d * (3 if i % 2 == 0 else 1)
                      for i, d in enumerate(reversed(digits[:-1]))) % 10) % 10
    if check != digits[-1]:
        return None
    if len(c) == 14 and c[0] == "0":
        c = c[1:]
    if len(c) < 13:
        c = c.zfill(13)
    if len(c) == 13 and (c[0] == "2" or c[:2] in ("02", "04")):
        return None  # store-internal (weighed goods labels, UPC in-store codes)
    return c


# ---------------------------------------------------------------- own brands

PRIVATE = {
    "konzum": {"konzum", "kplus", "konzumgastro", "konzumbio"},
    "spar": {"sbudget", "spar", "sparenjoy", "sparnaturpur", "sparpremium", "sparvital",
             "despar", "desparpremium", "sparfreefrom", "sparveggie", "sparvrtovihrvatske",
             "ekskluzivnozaspar", "pekaraspar", "sparoffice", "sparcreative", "sparfeinekuche",
             "spartogo", "sparnatur"},
    "kaufland": {"kclassic", "kbio", "kfavourites", "kgoldedition", "kwinteredition",
                 "kcarinura", "ktakeitveggie", "kfree", "kpurland", "ktogo", "bevola",
                 "exquisit", "livbo", "switchon", "kaufland"},
    "lidl": {"deluxe", "favorina", "milbona", "cien", "italiamo", "pilos", "nasamesnica",
             "livergy", "chefselect", "kania", "belbake", "sondey", "vitasia", "snackday",
             "eridanous", "freshona", "vemondo", "solevita", "gelatelli", "alesto",
             "mcennedy", "misterchoc", "tastino", "bellarom", "crownfield", "pepperts",
             "fincarre", "ducdecoeur", "sweetcorner", "floralys", "dulano", "combino", "nixe",
             "solmar", "oceansea", "freeway", "baresa", "parkside", "silvercrest",
             "livarno", "livarnohome", "esmara", "lupilu", "formil", "w5", "perlenbacher",
             "saguaro", "lordnelson", "linessa", "envia", "okusizavicaja", "lidl",
             "goldenseafood", "pikok", "goldessa", "trattoriaalfredo", "maribel", "fairglobe", "kingsland"},
}
PRIVATE_PREFIX = {  # brand starts with ... (Kaufland "K-Classic", "K- classic", ...)
    "kaufland": ("kclassic", "kbio", "kfav", "kgold"),
    "spar": ("spar", "despar"),
    "konzum": ("konzum", "kplus"),
}
# Chains whose own name on a product means own brand. Dukat and Pivac are left out: those are
# also ordinary brands that other chains sell.
OWN_NAME = {"tommy", "ktc", "boso", "ribola", "eurospin", "plodine", "studenac", "ntl",
            "gavranovic", "metro"}
PRIVATE_GTIN = {"lidl": ("405648", "4335619", "4052916", "4054599")}


def is_private(chain, nbrand, code):
    if nbrand and (nbrand in PRIVATE.get(chain, ()) or nbrand.startswith(PRIVATE_PREFIX.get(chain, ("\0",)))):
        return True
    if chain in OWN_NAME and nbrand and nbrand.startswith(chain):
        return True
    return bool(code) and code.startswith(PRIVATE_GTIN.get(chain, ("\0",)))


# ---------------------------------------------------------------- sizes

UNITS = {"kg": ("g", 1000), "g": ("g", 1), "gr": ("g", 1), "dag": ("g", 10), "mg": ("g", 0.001),
         "l": ("ml", 1000), "lit": ("ml", 1000), "dl": ("ml", 100), "cl": ("ml", 10), "ml": ("ml", 1)}
NUM = r"(\d+(?:[.,]\d+)?)"
RE_MULTI = re.compile(r"(\d+)\s*[x×*]\s*" + NUM + r"\s*(kg|gr|g|dag|mg|lit|l|dl|cl|ml)\b")
RE_SIZE = re.compile(NUM + r"\s*(kg|gr|g|dag|mg|lit|l|dl|cl|ml)\b")
RE_FREE = re.compile(RE_SIZE.pattern + r"\s*\+\s*" + RE_SIZE.pattern + r"\s*(?:gratis|besplatno|free)\b")
RE_COUNT = re.compile(r"\b(\d+)\s*(?:/\s*1\b|kom\b|kos\b|pcs\b|kom\.)")
RE_PCT = re.compile(NUM + r"\s*%")
RE_COUNT_ANY = re.compile(r"\b(\d+)\s*(?:/\s*1\b|kom\b|kos\b|pcs\b|kom\.|x\b)")
RE_ABBR = re.compile(r"([a-z]{2,})\.")  # "peril." = shortened word


def f(v):
    try:
        return float(str(v).replace(",", ".").strip().split()[0])
    except (ValueError, IndexError):
        return None


def size_from_name(n):
    """(kind, amount) from a folded name: ('g', 500.0), ('ml', 1500.0), ('kom', 16), or None."""
    m = list(RE_MULTI.finditer(n))
    if m:
        cnt, val, u = m[-1].groups()
        kind, mul = UNITS[u]
        return kind, int(cnt) * (f(val) or 0) * mul
    m = RE_FREE.search(n)  # "750 g + 75 g gratis" is a jar of 825 g
    if m:
        val, u, extra, unit = m.groups()
        if UNITS[u][0] == UNITS[unit][0]:
            return UNITS[u][0], f(val) * UNITS[u][1] + f(extra) * UNITS[unit][1]
    m = list(RE_SIZE.finditer(n))
    if m:
        val, u = m[-1].groups()
        kind, mul = UNITS[u]
        if f(val):
            return kind, f(val) * mul
    m = list(RE_COUNT.finditer(n))
    if m:
        return "kom", float(m[-1].group(1))
    return None


def size_from_fields(chain, unit, qty):
    """(weighed, size) from the unit and quantity columns, which each chain writes its own way."""
    u, q = fold(unit).strip(), f(qty)
    qtxt = fold(qty)
    if chain == "konzum":            # unit ko/kg; quantity "0.20 kg" / "1.00 ko" / "0.50 l"
        if u == "kg":
            return True, None
        if q and qtxt.endswith(" kg"):
            return False, ("g", q * 1000)
        if q and qtxt.endswith(" l"):
            return False, ("ml", q * 1000)
        return False, None
    if chain == "kaufland":          # KOM quantity is a weight even for non-food: not used
        return u == "kg", None
    if chain == "spar":              # kg/L/ml/g/kom with quantity in that unit
        if u == "kg":
            return (q == 1.0), (("g", q * 1000) if q and q != 1.0 else None)
        if u == "l" and q:
            return False, ("ml", q * 1000)
        if u in ("ml", "g") and q:
            return False, (u, q)
        if u == "kom" and q and q > 1:
            return False, ("kom", q)
        return False, None
    if chain == "lidl":              # "g (1kg)" 0,57 = 570 g; "ml (1 L)" 1,5 = 1.5 l; "kg (1kg)" = per kg
        if u.startswith("kg"):
            return True, None
        if u.startswith("g ") and q:
            return False, ("g", q * 1000)
        if u.startswith(("ml ", "l ")) and q:
            return False, ("ml", q * 1000)
        return False, None
    # Chains added later: only what cannot be misread. "kg" with no amount or 1 = sold per kg,
    # "0,5 kg" = a pack; a plain "kom" with an amount may be a weight (as at Kaufland): not used.
    m = RE_SIZE.search(qtxt)
    if m and u != "kg":
        kind, mul = UNITS[m.group(2)]
        return False, ((kind, f(m.group(1)) * mul) if f(m.group(1)) else None)
    if u == "kg":
        return (False, ("g", q * 1000)) if q and q != 1.0 else (True, None)
    if u in UNITS and q:
        kind, mul = UNITS[u]
        return False, (kind, q * mul)
    return False, None


def same_size(a, b):
    if a.weighed or b.weighed:
        return a.weighed and b.weighed
    if not a.size or not b.size:
        return None  # unknown
    (ka, va), (kb, vb) = a.size, b.size
    if {ka, kb} == {"g", "ml"}:
        ka = kb  # yoghurt 500 g vs 500 ml: same thing for comparison
    return ka == kb and abs(va - vb) <= 0.015 * max(va, vb)


# ---------------------------------------------------------------- name tokens

STOP = {"i", "s", "sa", "za", "u", "od", "na", "x", "n", "a", "cca", "ca", "kom", "ko", "kg",
        "g", "gr", "l", "ml", "dl", "kos", "pcs", "pak", "the", "di", "de", "la", "le", "with",
        "mix"[:0]}
CHAIN_WORDS = {"konzum", "spar", "kaufland", "lidl", "despar"} | OWN_NAME


class Item:
    __slots__ = ("id", "chain", "code", "gtin", "name", "brand", "nbrand", "btok", "tokens",
                 "nums", "size", "weighed", "private", "category", "product_id", "name_tokens",
                 "abbr")

    def __init__(self, id, chain, code, name, brand, category, unit, qty, product_id=None):
        name = " ".join((name or "").split())     # line breaks and double spaces in chain data
        self.id, self.chain, self.code, self.name, self.brand = id, chain, code, name, brand
        self.category, self.product_id = category, product_id
        self.gtin = gtin(code)
        self.nbrand = norm_brand(brand)
        self.private = is_private(chain, self.nbrand, self.gtin or code)
        n = fold(name).replace("_", " ")   # Kaufland "1kg_OC"
        self.abbr = frozenset(RE_ABBR.findall(n))
        weighed, fsize = size_from_fields(chain, unit, qty)
        nsize = size_from_name(n)
        if weighed and nsize and nsize[0] == "g" and not re.search(r"c?ca", n):
            weighed = False   # "BRAŠNO GLATKO 25kg" is a sack, even if the chain says per kg
        self.weighed = weighed
        self.size = None if weighed else (nsize or fsize)
        if self.size and self.size[1] > 200_000:
            self.size = None      # over 200 kg, litres or pieces: a misread field
        nums = {"p" + str(f(m)) for m in RE_PCT.findall(n)}
        nums |= {"c" + m for m in RE_COUNT_ANY.findall(n)}  # 5/1, 10 kom: pack counts must agree
        n = RE_PCT.sub(" ", n)
        n = RE_MULTI.sub(" ", n)
        n = RE_SIZE.sub(" ", n)
        n = RE_COUNT.sub(" ", n)
        raw = [t for t in re.split(r"[^a-z0-9]+", n) if t]
        for t in raw:
            if t.isdigit():
                nums.add(t)
        if "bio" in raw or "bio" in self.nbrand_or_empty() or "naturpur" in self.nbrand_or_empty():
            nums.add("bio")  # organic vs not organic is a real difference
        self.nums = frozenset(nums)
        self.btok = {t for t in re.split(r"[^a-z0-9]+", fold(brand)) if len(t) >= 2} - {"d", "o"}
        words = [t for t in raw if not t.isdigit() and t not in STOP and len(t) >= 2]
        self.name_tokens = frozenset(words)
        self.tokens = frozenset(t for t in words if t not in self.btok and t not in CHAIN_WORDS)
        if not self.tokens:   # name was only the brand ("TIROLSKA PODRAVKA" keeps tirolska)
            self.tokens = frozenset(words)

    def nbrand_or_empty(self):
        return self.nbrand or ""

    def key(self):
        """Blocking key: size bucket."""
        if self.weighed:
            return "w"
        if not self.size:
            return "?"
        kind, v = self.size
        return ("g" if kind in ("g", "ml") else kind) + str(round(v))


def tok_match(a, b, abbr):
    """1 for the same word; 1 for a word and its dotted abbreviation ("peril." / "perilice");
    0.8 for a word that merely starts like another ("derm" / "derma", but also "naranca" /
    "narancada", hence the lower weight)."""
    if a == b:
        return 1.0
    if len(a) >= 3 and len(b) >= 3:
        s, l = (a, b) if len(a) < len(b) else (b, a)
        if l.startswith(s):
            return 1.0 if s in abbr else 0.8
    return 0.0


def name_score(ta, tb, abbr=frozenset()):
    """Soft Dice: 2 * matched tokens / (|A| + |B|)."""
    if not ta or not tb:
        return 0.0
    left = sorted(tb)
    m = 0.0
    for t in sorted(ta, key=lambda t: (-len(t), t)):
        best, bi = 0.0, -1
        for i, u in enumerate(left):
            w = tok_match(t, u, abbr)
            if w > best:
                best, bi = w, i
                if w == 1.0:
                    break
        if bi >= 0:
            m += best
            del left[bi]
    return 2 * m / (len(ta) + len(tb))


def brand_check(a, b):
    """'same', 'clash' or 'unknown'."""
    if a.nbrand and b.nbrand:
        if a.nbrand == b.nbrand:
            return "same"
        s, l = sorted((a.nbrand, b.nbrand), key=len)
        if len(s) >= 3 and l.startswith(s):
            return "same"
        if a.btok and a.btok <= b.name_tokens or b.btok and b.btok <= a.name_tokens:
            return "same"
        return "clash"
    one, other = (a, b) if a.nbrand else (b, a)
    if not one.nbrand:
        return "unknown"
    return "same" if one.btok and one.btok <= (other.name_tokens | other.btok) else "unknown"


def score(a, b, generic=False):
    """(score, reason). generic=True compares names without brands."""
    sz = same_size(a, b)
    if sz is False and not generic:
        return 0.0, "size differs"
    if generic:
        if a.weighed != b.weighed:
            return 0.0, "weighed vs packed"
        if not a.weighed and a.size and b.size:
            (ka, va), (kb, vb) = a.size, b.size
            if ({ka, kb} != {"g", "ml"} and ka != kb) or not (0.75 <= va / vb <= 1.34):
                return 0.0, "size too different"
    br = "same" if generic else brand_check(a, b)
    if br == "clash":
        return 0.0, "brand differs"
    ta, tb = a.tokens, b.tokens
    if generic or br == "same":
        ta, tb = ta - b.btok, tb - a.btok   # drop the other side's brand words too
    s = name_score(ta, tb, a.abbr | b.abbr)
    why = []
    if a.nums and b.nums and a.nums != b.nums:
        s *= 0.5
        why.append("numbers differ")
    elif bool(a.nums) != bool(b.nums):
        s *= 0.95
        why.append("numbers on one side")
    if br == "unknown":
        s *= 0.9
        why.append("brand unknown")
    if sz is None and not generic:
        s *= 0.9
        why.append("size unknown")
    return round(s, 3), ", ".join(why) or "ok"


class Index:
    """Candidates for an item: same size bucket and at least one shared 4-letter word start."""

    def __init__(self, items):
        self.by = defaultdict(list)
        for it in items:
            for k in self.keys(it):
                self.by[k].append(it)

    @staticmethod
    def keys(it):
        return {(it.key(), t[:4]) for t in it.tokens if len(t) >= 3}

    def candidates(self, it, limit=40):
        c = Counter()
        for k in sorted(self.keys(it)):
            lst = self.by.get(k, ())
            if len(lst) > 3000:
                continue  # too common a word in this size bucket
            for o in lst:
                if o.chain != it.chain:
                    c[o] += 1
        return [o for o, _ in sorted(c.items(), key=lambda x: (-x[1], x[0].id))[:limit]]


def best_match(it, index, generic=False, ok=lambda o: True):
    best = (0.0, None, "")
    for o in index.candidates(it):
        if not ok(o):
            continue
        s, why = score(it, o, generic)
        if s > best[0]:
            best = (s, o, why)
    return best


# ---------------------------------------------------------------- offline calibration


def read_dir(d):
    items, n = [], 0
    for fn in sorted(os.listdir(d)):
        if not fn.endswith(".csv"):
            continue
        chain = fn[:-4]
        with open(os.path.join(d, fn), encoding="utf-8-sig", newline="") as fh:
            for r in csv.DictReader(fh):
                n += 1
                items.append(Item(n, chain, r["barcode"], r["name"], r["brand"], r["category"],
                                  r["unit"], r["quantity"]))
    return items


def evaluate(d):
    """Pretend items with a real barcode had none, match them by name against the other chains,
    and count how often the best name match has the same barcode. Barcode = ground truth.
    Items whose barcode is not sold by the other chain count as wrong if they match anything,
    so the measured precision is a lower bound (a different barcode can still be the same thing)."""
    items = read_dir(d)
    by_chain = defaultdict(list)
    for it in items:
        by_chain[it.chain].append(it)
    print("items:", {c: len(v) for c, v in by_chain.items()})
    print("with usable barcode:", {c: sum(1 for i in v if i.gtin) for c, v in by_chain.items()})
    print("own brand:", {c: sum(1 for i in v if i.private) for c, v in by_chain.items()})
    print("sold per kg:", {c: sum(1 for i in v if i.weighed) for c, v in by_chain.items()})
    print("size known:", {c: sum(1 for i in v if i.size or i.weighed) for c, v in by_chain.items()})
    gt = [i for i in items if i.gtin and not i.private]
    idx = Index(gt)
    gt_chains = defaultdict(set)
    for i in gt:
        gt_chains[i.gtin].add(i.chain)
    ths = [0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1.0]
    tot = {t: [0, 0] for t in ths}
    strict = {t: [0, 0] for t in ths}
    wrong_examples, right_examples = [], []
    exists = 0
    for it in gt:
        if len(gt_chains[it.gtin]) > 1:
            exists += 1
        s, o, why = best_match(it, idx)
        if not o:
            continue
        good = o.gtin == it.gtin
        is_strict = why == "ok" and same_size(it, o) is True
        for t in ths:
            if s >= t:
                tot[t][0] += 1
                tot[t][1] += good
                if is_strict:
                    strict[t][0] += 1
                    strict[t][1] += good
        if s >= REVIEW_MIN and (not WRONG_STRICT_ONLY or is_strict and s >= AUTO_ACCEPT):
            (right_examples if good else wrong_examples).append((s, it, o, why))
    print(f"\n{len(gt)} branded items with a barcode; {exists} of them are sold by another chain "
          f"(same barcode).")
    for title, tab in (("all name matches", tot),
                       ("strict: brand confirmed, size equal, no warnings", strict)):
        print(f"\n{title}\nthreshold  matches  correct  precision  recall_of_same_barcode")
        for t in ths:
            n, g = tab[t]
            print(f"   {t:.2f}  {n:8d} {g:8d}   {g / n if n else 0:7.3f}   {g / exists:7.3f}")
    import random
    random.seed(7)
    for title, ex in (("WRONG (different barcode) at >= REVIEW_MIN", wrong_examples),
                      ("RIGHT", right_examples)):
        print("\n" + title)
        for s, a, b, why in sorted(random.sample(ex, min(25, len(ex))), key=lambda x: -x[0]):
            print(f"  {s:.2f} [{why}] {a.chain}: {a.name} | {a.brand}  <>  {b.chain}: {b.name} | {b.brand}")


def sample(d, n):
    """Run the real matching rules on items without a usable barcode and print what they decide,
    for checking by hand. Same rules as `run`, without a database."""
    import random
    items = read_dir(d)
    idx = Index([i for i in items if not i.private])
    todo = [i for i in items if not i.gtin and not i.private]
    print(f"{sum(1 for i in items if not i.gtin)} items without usable barcode; "
          f"{len(todo)} of them are not own brands")
    auto, review = [], []
    for it in todo:
        s, o, why = best_match(it, idx, ok=lambda o, it=it: same_allowed(it, o))
        d_ = same_decision(s, why, it, o) if o else None
        if d_:
            (auto if d_ == "auto" else review).append((s, it, o, why))
    print(f"name matches auto-accepted: {len(auto)}, to review: {len(review)}")
    random.seed(11)
    for title, rows in (("AUTO", auto), ("REVIEW", review)):
        print("\n" + title)
        for s, a, b, why in sorted(random.sample(rows, min(n, len(rows))), key=lambda x: -x[0]):
            print(f"  {s:.2f} [{why}] {a.chain}: {a.name} | {a.brand} | {a.size}  <>  "
                  f"{b.chain}: {b.name} | {b.brand} | {b.size}")


# ---------------------------------------------------------------- decisions (shared by run and sample)


def generic(it):
    """Own brand, or no brand at all: never the same product as another chain's item by name."""
    return it.private or not it.nbrand


def same_allowed(it, o):
    """May o's product be the same product as it? Own brands never; two unbranded items are
    left to the similar-product groups."""
    return not o.private and not (generic(it) and generic(o))


def same_decision(s, why, a, b):
    """'auto', 'review' or None for a name match between two branded items."""
    if s >= AUTO_ACCEPT and why == "ok" and same_size(a, b) is True:
        return "auto"
    if s >= (AUTO_ACCEPT if a.gtin and b.gtin else REVIEW_MIN):
        return "review"   # two different real barcodes: only near-certain names are proposed
    return None


# ---------------------------------------------------------------- similar-product groups
#
# For each shopping-list item the user picks "exact product" or
# "any similar product". Similar = same kind of product, pack size within about 15%, compared
# per kg or litre; never mixing organic, lactose-free, diet or flavoured versions with normal ones.
# Every product (branded, own brand, fresh) can be in one similar group, but a group is kept only
# when it spans 2+ chains. Groups are built around a seed product (the most widely sold one),
# so they cannot drift: each member is compared with the seed, not with the last member.

SIMILAR_AUTO = 0.85    # kind-word score for joining a group automatically
SIMILAR_REVIEW = 0.60  # from here to SIMILAR_AUTO: review proposal (if the words are contained)
SIZE_TOL = 1.15        # pack sizes may differ by 15%
PRICE_CLOSE = 1.3      # "one word more" joins automatically only within 30% price per unit
PRICE_FACTOR = 5.0     # under 1/5 of the group median per unit = unit mix-up (per-egg price: 17x; cheap own brands: 2-5x)

# Words that say nothing about what the product is.
FILLER = {"razred", "klasa", "kl", "pak", "pakirano", "pakiranje", "vak", "vakuum", "vac", "pet",
          "lim", "limenka", "staklo", "stakl", "tetra", "gastro", "mm", "extra", "classic",
          "klasik", "original", "premium", "rfs", "rfz", "hr", "del", "delikatesa", "delikates",
          "svj", "svjez", "svjeze", "svjeza", "svjezi", "svjezih", "rezani", "narezani", "rez",
          "kom", "kos", "pcs", "uzgoj", "podni", "podnog", "nmnp", "sb", "xxl", "xl", "maxi",
          "family", "obiteljsko", "obiteljski", "akcija", "novo", "new", "gratis", "pec", "pecen",
          "raz", "oc", "tip", "pakirani", "pakirana", "hdpe", "esl", "cepom", "pvc", "ugost", "snizenje", "rinfuza", "rinfuzi", "rinfuzno", "rinf", "rfuz", "kg"}
# Variant markers: two products are similar only if they have the same variant markers.
VARIANT_WORDS = {
    "bio": {"bio", "eko", "organic", "organski", "ekoloski", "ekoloska", "naturpur", "kbio", "biozone"},
    "uht": {"uht", "trajno", "trajni"},
    "goat/sheep": {"kozje", "kozji", "kozja", "kozjeg", "ovcje", "ovciji", "ovcji", "ovcja",
                   "bivolje", "bivolji"},
    "plant": {"beyond", "vegan", "veganski", "veganska", "vegansko", "veggie", "vegi", "vegetarijanski", "vegetarijanska", "biljni", "biljna", "plant"},
    "diet": {"light", "lagani", "lagan", "lagano", "zero", "dijet", "dijetalni", "fit", "protein",
             "proteinski", "proteinska", "high", "0kcal"},
    "free range": {"slobodnog", "slobodni", "slobodan", "freerange"},
    "frozen": {"frozy", "smrznut", "smrznuto", "smrznuta", "smrznuti", "smrz", "zamrznut", "zamrznuto",
               "duboko"},
    "caged": {"kavez", "kavezni", "kaveznog"},
    "integral": {"integralni", "integralno", "integralna", "integral", "crni", "crno", "crna",
                 "polubijeli", "polubijelo", "tamni", "tamna", "smedi", "smeda", "smede"},
    "day": {"dnevna", "dnevni", "dnevno", "day"},          # face creams
    "night": {"nocna", "nocni", "nocno", "night"},
}
# Grain other than wheat: corn bread is not a cheap version of white bread, nor is corn flour.
GRAIN = {"kukuruz": "corn", "razen": "rye", "pirov": "spelt", "zoben": "oat", "heljd": "buckwheat",
         "jecm": "barley"}
FLAVOUR_STEMS = ("jagod", "malin", "borovnic", "visnj", "bresk", "marelic", "banan", "ananas",
                 "mango", "kokos", "cokol", "cok", "kakao", "vanil", "karamel", "ljesnj", "badem",
                 "pistac", "kava", "cappucc", "ment", "limun", "naranc", "jabuk", "kruska",
                 "grozd", "sljiv", "smokv", "cimet", "med", "sir", "paprik", "chili", "ljut",
                 "cesnj", "luk", "jogurt", "vrhnj", "tikv", "rajcic", "pizza", "dimlj", "kupin",
                 "ribiz", "brusnic", "lubenic", "dinj", "kivi", "grejp", "mandarin", "multivit",
                 "tropic", "cherry", "lesnik", "lesnjak", "orah", "kikiriki", "susam", "mak", "kim",
                 "cola", "kola", "tonic", "bosiljk", "origano", "majcin", "ruzmarin", "tuna", "losos", "sardin", "pilet",
                 "pile", "pure", "svinj", "gove", "telet", "junet", "janj", "sunk", "slanin",
                 "panc", "kobas", "salam")
# Different spellings of one flavour, and shortened words that are only a flavour with a dot.
SAME_FLAVOUR = {"cok": "cokol", "kola": "cola", "lesnik": "ljesnj", "lesnjak": "ljesnj", "pilet": "pile"}
FLAVOUR_ABBR = {"jag": "jagod", "nar": "naranc", "naran": "naranc", "van": "vanil", "jab": "jabuk",
                "bor": "borovnic", "vis": "visnj", "bre": "bresk", "mal": "malin", "ban": "banan",
                "lim": "limun"}
# Model and type codes: bulbs H4 / H7 / E27, batteries, paper A4. Not "t550" (flour).
RE_CODE = re.compile(r"[a-z]{1,3}\d{1,4}[a-z]{0,2}")
EGG_GRADES = {"s", "m", "l", "xl"}
NO_LACTOSE = ("laktoz", "lactose", "lf")


class SimilarVocab:
    """Words worth comparing: used by 2+ chains; brand words dropped only when they are mostly
    brands (Dukat, Vindija) and not product words that also appear as brands (vino, čips)."""

    def __init__(self, items):
        in_name, in_brand = defaultdict(set), Counter()
        name_count = Counter()
        for it in items:
            for t in it.name_tokens:
                in_name[t[:5]].add(it.chain)
                name_count[t] += 1
                if t in it.btok:
                    in_brand[t] += 1
        self.starts = {t for t, c in in_name.items() if len(c) >= 2}   # word starts (5 letters)
        self.brands = {t for t, n in in_brand.items() if n >= 0.3 * name_count[t] and n >= 3}


def kind_features(it, vocab):
    """(kind words, variant markers, numbers, words only this chain uses) for similar matching."""
    n = fold(it.name).replace("_", " ")
    raw = [t for t in re.split(r"[^a-z0-9]+", RE_SIZE.sub(" ", RE_MULTI.sub(" ", n))) if t]
    allw = set(raw) | it.btok | ({it.nbrand} if it.nbrand else set())
    variants = set()
    for name, words in VARIANT_WORDS.items():
        if allw & words or (name == "bio" and it.nbrand and ("bio" in it.nbrand or "naturpur" in it.nbrand)):
            variants.add(name)
    if any(w.startswith(NO_LACTOSE) for w in allw) or ("free" in allw and "from" in allw) \
            or (it.nbrand and "freefrom" in it.nbrand):
        variants.add("lactose-free")
    if "gluten" in n or "glutena" in n:
        variants.add("gluten-free")
    if "bez" in allw and any(w.startswith("secer") for w in allw):
        variants.add("diet")
    variants |= {g for t in allw for stem, g in GRAIN.items() if t.startswith(stem)}
    big_drink = bool(it.size) and it.size[0] == "ml" and it.size[1] >= 1000
    egg = "jaja" in raw or "jaje" in raw
    flav, words, alone, codes = set(), set(), set(), set()
    variant_words = set().union(*VARIANT_WORDS.values())
    for t in it.name_tokens:
        if t == "lim" and big_drink:   # "lim." is a can (limenka) up to 0.5 l, lemon on a big bottle
            flav.add("limun")
        if t in it.btok or t in vocab.brands or t in FILLER or t in CHAIN_WORDS:
            continue
        if any(len(b) >= 2 and b.startswith(t) or len(b) >= 4 and t.startswith(b) for b in it.btok):
            continue  # "bre" from brand "Z bregov", "virovitica" from brand "Viro"
        for s in FLAVOUR_STEMS:
            if t.startswith(s):
                flav.add(SAME_FLAVOUR.get(s, s))
                break
        if t in it.abbr and t in FLAVOUR_ABBR:   # "jag." = jagoda: a flavour, not a word of its own
            flav.add(FLAVOUR_ABBR[t])
            continue
        if RE_CODE.fullmatch(t) and not egg:
            if re.fullmatch(r"t\d{3,4}", t):
                codes.add(t[1:])               # flour T550 = T-550
            else:
                codes.add("k" + t)
            continue
        if t in variant_words:
            continue  # variants are compared on their own
        if t[:5] not in vocab.starts:
            if len(t) >= 4:
                alone.add(t)   # "VIN", "PULA", but also "frape": see similar_score
            continue
        words.add(t)
    nums = {x for x in it.nums if x.startswith(("p", "c"))}  # fat %, pack count (20/1)
    nums |= {x for x in it.nums if x.isdigit()} | codes
    nums |= {"spf" + m for m in re.findall(r"spf\s*(\d+)", n)}   # sun protection factor
    if egg:
        # "M", or run together with "razred": "Gala Jaja svj.Aklas.Mraz.podni uzgoj10/1"
        grade = [t if t in EGG_GRADES else t[:-3] for t in raw
                 if t in EGG_GRADES or (t.endswith("raz") and t[:-3] in EGG_GRADES)]
        if grade:
            nums.add("grade " + grade[-1])   # last: "JAJA S BUDGET L 10/1" is size L
    variants |= {"flavour " + s for s in flav}
    return frozenset(words), frozenset(variants), frozenset(nums), frozenset(alone)


def product_features(rep, items, pieces, vocab):
    """kind_features of a product, with the variant markers its chains agree on: one chain's
    "MLIJEKO 1L" does not make a UHT milk fresh, and one odd name does not make it organic."""
    words, variants, nums, alone = kind_features(rep, vocab)
    if len(items) > 1:
        every = [kind_features(it, vocab) for it in items]
        seen = Counter(v for f_ in every for v in f_[1])
        need = 1 if len(items) <= 3 else max(2, 0.25 * len(items))
        variants = frozenset(v for v, c in seen.items() if c >= need)
        full = Counter(w for f_ in every for w in f_[0])
        words = frozenset(max((w for w in full if w.startswith(t) and w not in rep.abbr), key=lambda w: (full[w], w), default=t)
                          if t in rep.abbr else t for t in words)
        pct = Counter(frozenset(x for x in f_[2] if x.startswith("p")) for f_ in every)
        pct.pop(frozenset(), None)
        if pct:
            nums = frozenset(x for x in nums if not x.startswith("p")) | max(pct.items(), key=lambda v: (v[1], sorted(v[0])))[0]
    if not rep.size or rep.size[0] != "kom":
        nums = frozenset(x for x in nums if not x.startswith("c")) | ({f"c{pieces}"} if pieces > 1 else frozenset())
    return words, variants, nums, alone


def similar_size(a, b):
    """Pack sizes within 15%, or both per kg; a per-kg item also fits a pack of about 1 kg."""
    if a.weighed and b.weighed:
        return True
    if a.weighed or b.weighed:
        packed = b if a.weighed else a
        return bool(packed.size) and packed.size[0] == "g" and 1000 / SIZE_TOL <= packed.size[1] <= 1000 * SIZE_TOL
    if not a.size or not b.size:
        return False
    (ka, va), (kb, vb) = a.size, b.size
    if ka != kb and {ka, kb} != {"g", "ml"}:
        return False
    return va > 0 and vb > 0 and max(va, vb) / min(va, vb) <= SIZE_TOL


def similar_score(fa, fb, a, b):
    """(score, decision) for two items' kind features; decision 'auto', 'review' or None."""
    (wa, va, na, xa), (wb, vb, nb, xb) = fa, fb
    if not wa or not wb or va != vb or not similar_size(a, b):
        return 0.0, None
    left, m = sorted(wb), 0.0
    for t in sorted(wa, key=lambda t: (-len(t), t)):
        best, bi = 0.0, -1
        for i, u in enumerate(left):
            w = tok_match(t, u, a.abbr | b.abbr)
            if w > best:
                best, bi = w, i
        if bi >= 0:
            m += best
            del left[bi]
    dice = 2 * m / (len(wa) + len(wb))
    contained = m >= min(len(wa), len(wb)) - 0.4   # the shorter name's words are all there
    pa, pb = {x for x in na if x.startswith(("p", "s"))}, {x for x in nb if x.startswith(("p", "s"))}
    ca, cb = {x for x in na if x.startswith("c")}, {x for x in nb if x.startswith("c")}
    if ca and cb and ca != cb:
        return round(dice * 0.5, 3), None              # 20 cups vs 50 cups
    ga, gb = {x for x in na if x.startswith("g")}, {x for x in nb if x.startswith("g")}
    if ga != gb:
        return round(dice * 0.5, 3), None              # egg size class
    da, db = {x for x in na if x.isdigit()}, {x for x in nb if x.isdigit()}
    if (pa and pb and pa != pb) or (da and db and da != db):
        return round(dice * 0.5, 3), None              # 2.8% vs 3.2%, egg M vs L, T-400 vs T-550
    ka, kb = {x for x in na if x.startswith("k")}, {x for x in nb if x.startswith("k")}
    if ka and kb and ka != kb:
        return round(dice * 0.5, 3), None              # bulbs H4 vs H7
    if da != db and any(t.startswith("boj") for t in wa & wb):
        return round(dice * 0.5, 3), None              # hair colour: the number is the shade
    one_sided = bool(pa) != bool(pb) or bool(ka) != bool(kb)
    # Little is known when at most one common word is left and a chain adds a word of its own:
    # "banane" / "frape banane", "kruh" / "kruh zagorac". The price must agree then.
    thin = (xa or xb) and min(len(wa), len(wb)) == 1
    if dice >= SIMILAR_AUTO and contained and not one_sided:
        return round(dice, 3), "one word more" if thin else "auto"
    if contained and not one_sided and abs(len(wa) - len(wb)) == 1 and min(len(wa), len(wb)) >= 1 \
            and not (xa | xb):
        return round(dice, 3), "one word more"   # auto only if the prices agree (build_similar)
    if dice >= SIMILAR_REVIEW and contained:
        return round(dice, 3), "review"
    return round(dice, 3), None


NOT_SIMILAR = ("cigar", "duhan", "terea", "iqos", "vuse", "heets", "tobacco", "snus")


GENERIC_KIND = {"sprej", "set", "gel", "krema", "sredstvo", "ulje", "mix", "paket", "proizvod",
                "artikl", "dodatak", "pribor"}


def similar_eligible(it):
    """Needs a pack size (or per kg). Tobacco is never substituted: the brand is the product."""
    if any(t.startswith(NOT_SIMILAR) for t in it.name_tokens | it.btok):
        return False
    return bool(it.weighed or it.size)


def build_similar(reps, vocab, rejected=frozenset(), accepted=None, chains_of=None, unit_price=None,
                  feats=None, cats=None):
    # accepted: {product key: product key whose group it must join}; rejected: {(key, seed key)}
    """Group products. reps: {product key: representative Item}; chains_of: {key: set of chains}.
    Returns (group of each product key -> seed key, review proposals [(key, seed key, score)])."""
    # cats: {product key: category}: products of two different categories are never similar.
    if feats is None:
        feats = {k: kind_features(it, vocab) for k, it in reps.items() if similar_eligible(it)}
    cats = cats or {}
    feats = {k: v for k, v in feats.items() if v[0] and not v[0] <= GENERIC_KIND}
    order = sorted(feats, key=lambda k: (-len(chains_of.get(k, ())), len(feats[k][0]), str(k)))
    seeds_by_word = defaultdict(list)
    group, proposals = {}, []
    rank = {k: i for i, k in enumerate(order)}   # ties are broken by this fixed order
    for k in order:
        it, fk = reps[k], feats[k]
        cand = Counter()
        for t in sorted(fk[0]):
            for s in seeds_by_word.get(t[:4], ()):
                cand[s] += 1
        best = (0.0, None, None)
        # Names as long as this one first: a bare "KRUMPIR" shares its one word with hundreds of
        # fries, and the other chains' bare "KRUMPIR" must still be among the 60 looked at.
        for s, _ in sorted(cand.items(), key=lambda x: (-x[1], abs(len(feats[x[0]][0]) - len(fk[0])), rank[x[0]]))[:60]:
            if (k, s) in rejected or (cats.get(k) and cats.get(s) and cats[k] != cats[s]):
                continue
            sc, dec = similar_score(fk, feats[s], it, reps[s])
            if dec == "one word more":
                # "šećer" vs "šećer kristal": one descriptor more. Join only if the price per kg or
                # litre agrees within PRICE_CLOSE.
                ua, ub = (unit_price or {}).get(k), (unit_price or {}).get(s)
                dec = "auto" if ua and ub and max(ua, ub) / min(ua, ub) <= PRICE_CLOSE else "review"
            if dec and (sc, dec == "auto") > (best[0], best[2] == "auto"):
                best = (sc, s, dec)
        if best[2] == "auto":
            group[k] = best[1]
        else:
            if best[2] == "review":
                proposals.append((k, best[1], best[0]))
            group[k] = k   # a seed of its own
            for t in sorted(fk[0]):
                seeds_by_word[t[:4]].append(k)
    # Keep only groups that span 2+ chains.
    # Price check: a member priced per kg / litre / piece at under a fifth of the group's median is
    # almost always a unit mix-up in the chain's data (e.g. a 10-egg pack priced per egg). Take it
    # out and send it to review instead of letting it win "cheapest similar product". Expensive
    # members (premium brands) stay: they never win the cheapest-product choice.
    if unit_price:
        members = defaultdict(list)
        for k, sd in group.items():
            members[sd].append(k)
        for sd, ks in members.items():
            known = sorted(unit_price[k] for k in ks if unit_price.get(k))
            if len(known) < 3:
                continue
            med = known[len(known) // 2]
            for k in ks:
                u = unit_price.get(k)
                if u and u < med / PRICE_FACTOR:   # only too cheap matters: it would win "cheapest"
                    proposals.append((k, sd, 0.0, f"price per unit {u:.4g} vs group median {med:.4g}"))
                    del group[k]   # the group keeps its key even if its seed is taken out
    for a, b in (accepted or {}).items():   # decisions from the review table win
        if a in group and b in group:
            group[a] = group[b]
    chains, count = defaultdict(set), Counter()
    for k, s in group.items():
        chains[s] |= chains_of.get(k) or {reps[k].chain}
        count[s] += 1
    group = {k: s for k, s in group.items() if len(chains[s]) >= 2 and count[s] >= 2}
    return group, proposals, feats


# Everyday kinds checked by hand in the test: (title, name word starts, variants, size).
EVERYDAY = [("eggs 10 M", ("jaj",), set(), ("kom", 10)),
            ("white bread ~500 g", ("kruh", "bijel"), set(), ("g", 500)),
            ("fresh milk 1 l", ("mlijek",), set(), ("ml", 1000)),
            ("UHT milk 1 l", ("mlijek",), {"uht"}, ("ml", 1000)),
            ("sugar 1 kg", ("secer",), set(), ("g", 1000)),
            ("flour 1 kg", ("brasn",), set(), ("g", 1000)),
            ("sunflower oil 1 l", ("ulje", "suncok"), set(), ("ml", 1000)),
            ("bananas per kg", ("banan",), set(), None),
            ("apples per kg", ("jabuk",), set(), None),
            ("butter 250 g", ("maslac",), set(), ("g", 250))]


def everyday_hit(it, feat, words, need, size):
    if not all(any(t.startswith(w) for t in it.name_tokens) for w in words):
        return False
    if {v for v in feat[1] if not v.startswith("flavour")} != need:
        return False
    if size is None:
        return it.weighed
    return bool(it.size) and (it.size[0] == "kom") == (size[0] == "kom") and \
        abs(it.size[1] - size[1]) <= 0.16 * size[1]


def print_groups(reps, chains_of, members, feats, n, cover=None):
    """Group sizes, n random groups and the everyday kinds, for checking by hand."""
    import random
    sizes = Counter(min(len(v), 20) for v in members.values())
    print("group sizes (products, 20 = 20+):", dict(sorted(sizes.items())))

    def show(s):
        it = reps[s]
        lbl = " ".join(sorted(feats[s][0])) + " | " + ", ".join(sorted(feats[s][1] | feats[s][2]))
        out = [f"  [{lbl}] {('per kg' if it.weighed else it.size)}"]
        for k in sorted(members[s], key=lambda k: reps[k].chain)[:12]:
            out.append(f"      {'/'.join(sorted(chains_of[k]))}: {reps[k].name} | {reps[k].brand}")
        if len(members[s]) > 12:
            out.append(f"      ... {len(members[s]) - 12} more")
        return "\n".join(out)

    random.seed(5)
    print(f"\n== {n} random groups")
    for s in random.sample(sorted(members, key=str), min(n, len(members))):
        print(show(s))
    for title, words, need, size in EVERYDAY:
        print(f"\n== everyday: {title}")
        hits = [s for s in members if everyday_hit(reps[s], feats[s], words, need, size)]
        for s in sorted(hits, key=lambda s: -len(members[s]))[:5]:
            if cover:
                print(f"  stores listing a product of this group: {cover(members[s])}")
            print(show(s))
        if not hits:
            print("  (no group)")


def similar_offline(d, n):
    """Build similar groups from products.csv files (products = items sharing a barcode) and print
    measurements and samples for checking by hand."""
    import random
    items = read_dir(d)
    vocab = SimilarVocab(items)
    reps, chains_of = {}, defaultdict(set)
    pref = {"kaufland": 0, "spar": 1, "konzum": 2, "lidl": 3}
    for it in sorted(items, key=lambda i: pref.get(i.chain, 9)):
        k = it.gtin or f"item{it.id}"
        reps.setdefault(k, it)
        chains_of[k].add(it.chain)
    t0 = dt.datetime.now()
    group, proposals, feats = build_similar(reps, vocab, chains_of=chains_of)
    members = defaultdict(list)
    for k, s in group.items():
        members[s].append(k)
    span = Counter(len(set().union(*(chains_of[k] for k in v))) for v in members.values())
    print(f"{len(reps):,} products, {len(feats):,} eligible (size known or per kg), "
          f"{len(group):,} in {len(members):,} similar groups (chains spanned: {dict(span)}); "
          f"{len(proposals):,} review proposals; {(dt.datetime.now() - t0).seconds} s")
    print_groups(reps, chains_of, members, feats, n)
    print(f"\n== {min(n, len(proposals))} random review proposals")
    for k, s, sc in random.sample(proposals, min(n, len(proposals))):
        print(f"  {sc:.2f} {reps[k].chain}: {reps[k].name}  <>  {reps[s].chain}: {reps[s].name}")


def view(items, key, vocab):
    """Everything the chains together say about each product. key(item) = its product."""
    items_of = defaultdict(list)
    for it in items:
        if key(it) is not None:
            items_of[key(it)].append(it)
    reps, pieces, feats, cats = {}, {}, {}, {}
    for k, its in items_of.items():
        its.sort(key=lambda it: it.id)   # the same answer in whatever order the rows come
        reps[k], pieces[k] = catalog.merged(its)
        cats[k] = catalog.category(its)
        if similar_eligible(reps[k]):
            feats[k] = product_features(reps[k], its, pieces[k], vocab)
    return items_of, reps, pieces, feats, cats


def catalog_offline(d, n):
    """Names, categories, pack families and similar groups from products.csv files, for checking
    by hand (no database)."""
    import random
    items = read_dir(d)
    vocab = SimilarVocab(items)
    t0 = dt.datetime.now()
    items_of, reps, pieces, feats, cats = view(items, lambda it: it.gtin or f"item{it.id}", vocab)
    chains_of = {k: {it.chain for it in v} for k, v in items_of.items()}
    random.seed(11)
    wide = sorted(k for k in reps if len(chains_of[k]) >= 3)
    print(f"{len(items):,} items, {len(reps):,} products, {len(wide):,} sold by 3+ chains; {(dt.datetime.now() - t0).seconds} s")
    for title, ks in (("all", list(reps)), ("3+ chains", wide)):
        print(f"category known, {title}: {sum(1 for k in ks if cats[k]) / max(1, len(ks)):.1%}")
    count, wcount = Counter(cats.values()), Counter(cats[k] for k in wide)
    print("== categories: products (sold by 3+ chains), samples")
    for _, _, code, name in catalog.CATEGORIES:
        ks = [k for k in wide if cats[k] == code]
        print(f"{name}: {count[code]:,} ({wcount[code]:,}): " + " ; ".join(reps[k].name for k in random.sample(ks, min(max(14, n // 2), len(ks)))))
    print("== what a shopper sees first in each category")
    for _, _, code, name in catalog.CATEGORIES:
        ks = sorted((k for k in wide if cats[k] == code), key=lambda k: (-len(chains_of[k]), k))
        print(f"first in {name}: " + " ; ".join(reps[k].name for k in ks[:90]))
    none = sorted((k for k in wide if not cats[k]), key=lambda k: (-len(chains_of[k]), k))
    print("== no category, sold most widely: " + " ; ".join(reps[k].name for k in none[:max(250, 40 * n)]))
    lost = Counter(w for k in reps if not cats[k] for w in set(re.findall(r"[a-z]{3,}", fold(reps[k].name))))
    print("== words of all products without a category: " + ", ".join(f"{w} {c}" for w, c in lost.most_common(20 * n)))
    print("== names chosen")
    for k in random.sample(wide, min(40, len(wide))):
        others = sorted({it.name for it in items_of[k]} - {reps[k].name})
        print(f"  {reps[k].name}   <=   " + " ; ".join(others[:5]))
    fam = catalog.families(reps, items_of, cats=cats)
    groups = defaultdict(list)
    for k, f_ in fam.items():
        groups[f_].append(k)
    print(f"== pack families: {len(groups):,} with {len(fam):,} products; multipacks: {sum(1 for v in pieces.values() if v > 1):,}")
    big = sorted((g for g in groups.values() if any(len(chains_of[k]) >= 3 for k in g)), key=str)
    show = [g for g in big if any("noodles" in fold(reps[k].name) for k in g)] + random.sample(big, min(n, len(big)))
    for g in show:
        print("  " + "  ||  ".join(f"{reps[k].name} [{reps[k].size[1]:g} {reps[k].size[0]}, {pieces[k]} pcs, {len(chains_of[k])} ch]"
                                 for k in sorted(g, key=lambda k: reps[k].size[1])))
    group, proposals, feats = build_similar(reps, vocab, chains_of=chains_of, feats=feats, cats=cats)
    members = defaultdict(list)
    for k, s in group.items():
        members[s].append(k)
    span = Counter(len(set().union(*(chains_of[k] for k in v))) for v in members.values())
    print(f"== similar groups: {len(group):,} products in {len(members):,} groups (chains spanned: {dict(sorted(span.items()))}); {(dt.datetime.now() - t0).seconds} s")
    print_groups(reps, chains_of, members, feats, n)


# ---------------------------------------------------------------- database


def item_hash(ean, name, brand, unit, qty):
    h = zlib.crc32("|".join([MATCH_VERSION, ean or "", name or "", brand or "", unit or "",
                             qty or ""]).encode())
    return h - (1 << 32) if h >= (1 << 31) else h


PREFERRED_NAME = {"kaufland": 0, "spar": 1, "konzum": 2, "lidl": 3}


def connect():
    import psycopg
    url = os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("DATABASE_URL is not set")
    return psycopg.connect(url, prepare_threshold=None)


class awake:
    """Keeps the connection open while Python works out something long: the database hangs up on
    a session that asks nothing for five minutes. Only around code that does not use it."""

    def __init__(self, conn, every=60):
        self.conn, self.every, self.done = conn, every, threading.Event()

    def _ask(self):
        while not self.done.wait(self.every):
            try:
                self.conn.execute("SELECT 1")
            except Exception:   # the next real query says what is wrong
                return

    def __enter__(self):
        self.thread = threading.Thread(target=self._ask, daemon=True)
        self.thread.start()

    def __exit__(self, *_):
        self.done.set()
        self.thread.join()


def run(rematch_all=False, regroup_all=False):
    t0 = dt.datetime.now()
    with connect() as conn, conn.cursor() as cur:
        # Packed, because every product is read every day and Neon counts the bytes it sends.
        items, stored = [], {}
        for (id_, chain, ean, name, brand, cat, unit, qty, pid, mh) in fetch_packed(
                cur, """SELECT id, chain_code, ean, name, brand, category, unit, quantity,
                               product_id, match_hash FROM chain_items ORDER BY id"""):
            id_, pid, mh = int(id_), int(pid) if pid else None, int(mh) if mh else None
            it = Item(id_, chain, ean, name, brand, cat, unit, qty, pid)
            items.append(it)
            stored[id_] = (pid, mh, item_hash(ean, name, brand, unit, qty))
        by_id = {it.id: it for it in items}
        pending = [it for it in items
                   if rematch_all or it.product_id is None or stored[it.id][1] != stored[it.id][2]]
        n_new = sum(1 for it in pending if it.product_id is None)
        print(f"{len(items):,} chain items, {len(pending):,} new or changed "
              f"({n_new:,} new, {len(pending) - n_new:,} changed)")
        if not pending:
            if regroup_all:
                regroup(conn, cur, items, by_id)
            report(cur)
            return

        by_gtin = {g: int(pid) for pid, g in fetch_packed(
            cur, "SELECT id, gtin FROM products WHERE gtin IS NOT NULL")}
        cur.execute("SELECT kind, item_id, candidate_item_id FROM product_match_review "
                    "WHERE status = 'rejected'")
        rejected = set()
        for k, a, b in cur.fetchall():
            rejected |= {(k, a, b), (k, b, a)}
        # Accepted proposals are kept when an item is matched again (e.g. --rematch-all).
        cur.execute("SELECT kind, item_id, candidate_item_id FROM product_match_review "
                    "WHERE status = 'accepted' ORDER BY id")
        accepted = {}
        for k, a, b in cur.fetchall():   # both ways: whichever item is matched first
            accepted.setdefault((k, a), b)
            accepted.setdefault((k, b), a)
        keeper = awake(conn)
        keeper.__enter__()
        pend_ids = {it.id for it in pending}
        members = defaultdict(set)      # product id -> item ids
        for it in items:
            if it.id in pend_ids:
                it.product_id = None
            elif it.product_id:
                members[it.product_id].add(it.id)
                if it.gtin:   # also barcodes whose item joined another product by name
                    by_gtin[it.gtin] = it.product_id

        new_products = {}               # temporary key (negative) -> Item that defines it
        next_tmp = [0]

        def new_product(it):
            next_tmp[0] -= 1
            new_products[next_tmp[0]] = it
            return next_tmp[0]

        method = {}
        # 1. Same real barcode = same product.
        for it in sorted(pending, key=lambda i: PREFERRED_NAME.get(i.chain, 9)):
            if not it.gtin:
                continue
            pid = by_gtin.get(it.gtin)
            if pid is None:
                pid = by_gtin[it.gtin] = new_product(it)
            it.product_id = pid
            members[pid].add(it.id)
            method[it.id] = "ean"

        def chains_of(pid):
            return {by_id[i].chain for i in members[pid]}

        gtin_products = set(by_gtin.values())

        def own_product(it):
            """Keep the product the item had alone before (stable ids), else a new one."""
            old = stored[it.id][0]
            if old and old > 0 and not members[old] and old not in gtin_products:
                it.product_id = old
            else:
                it.product_id = new_product(it)
            members[it.product_id].add(it.id)
            method[it.id] = "new"

        # 2. Names: items without a barcode, and barcodes only one chain sells (maybe the
        #    other chains use a different barcode for the same thing).
        index = Index([i for i in items if not i.private])
        reviews, n_auto, n_review = [], 0, 0
        for it in pending:
            if it.private or (it.gtin and len(members[it.product_id]) > 1):
                continue

            def ok(o, it=it):
                return (o.product_id is not None and o.product_id != it.product_id
                        and same_allowed(it, o) and it.chain not in chains_of(o.product_id)
                        and ("same", it.id, o.id) not in rejected)
            s, o, why = best_match(it, index, ok=ok)
            decision = same_decision(s, why, it, o) if o else None
            forced = by_id.get(accepted.get(("same", it.id)))
            if forced and forced.product_id is not None and ok(forced):
                o, decision = forced, "auto"
            if decision == "auto":
                n_auto += o is not forced
                if it.product_id:
                    members[it.product_id].discard(it.id)
                it.product_id = o.product_id
                members[o.product_id].add(it.id)
                method[it.id] = "review" if o is forced else "name"
            else:
                if decision == "review":
                    reviews.append(("same", it.id, o.id, s, why))
                    n_review += 1
                if not it.product_id:   # own product now, so later items can match it
                    own_product(it)
        print(f"barcode matches: {sum(1 for v in method.values() if v == 'ean'):,}; "
              f"name matches stored: {n_auto:,}; sent to review: {n_review:,}")

        # Everything else (own brands) becomes its own product.
        for it in pending:
            if it.id not in method:
                own_product(it)
        # Products emptied in step 2 (their only item joined another product) are deleted below.

        # ---- write
        keeper.__exit__()
        real = {}
        if new_products:
            cur.execute("SELECT nextval('products_id_seq') FROM generate_series(1, %s)",
                        (len(new_products),))
            real = dict(zip(sorted(new_products), [r[0] for r in cur.fetchall()]))
            with cur.copy("""COPY products (id, gtin, name, norm_name, brand, size_amount,
                             size_unit, sold_by_weight, private_label, own_chain, category)
                             FROM STDIN""") as cp:
                for tmp, it in new_products.items():
                    cp.write_row((real[tmp], it.gtin, it.name, " ".join(sorted(it.tokens)),
                                  it.brand or None, round(it.size[1], 3) if it.size else None,
                                  it.size[0] if it.size else None, it.weighed, it.private,
                                  it.chain if it.private else None, it.category or None))

        def rid(pid):
            return real.get(pid, pid)

        cur.execute("""CREATE TEMP TABLE match_tmp (id int PRIMARY KEY, product_id int,
                       match_hash int, match_method text) ON COMMIT DROP""")
        with cur.copy("COPY match_tmp FROM STDIN") as cp:
            for it in pending:
                cp.write_row((it.id, rid(it.product_id), stored[it.id][2], method[it.id]))
        cur.execute("""UPDATE chain_items c SET product_id = t.product_id,
                         match_hash = t.match_hash, match_method = t.match_method
                       FROM match_tmp t WHERE c.id = t.id
                         AND (c.product_id, c.match_hash, c.match_method) IS DISTINCT FROM
                             (t.product_id, t.match_hash, t.match_method)""")
        print(f"chain items updated: {cur.rowcount:,}")

        if len(reviews) > MAX_PROPOSALS:
            print(f"{len(reviews):,} proposals; keeping the {MAX_PROPOSALS:,} with the best score")
            reviews = sorted(reviews, key=lambda r: -r[3])[:MAX_PROPOSALS]
        cur.executemany("""INSERT INTO product_match_review(kind, item_id, candidate_item_id,
                             score, reason) VALUES (%s, %s, %s, %s, %s)
                           ON CONFLICT (kind, item_id, candidate_item_id) DO NOTHING""", reviews)
        cur.execute("""DELETE FROM products p WHERE NOT EXISTS
                         (SELECT 1 FROM chain_items c WHERE c.product_id = p.id)
                       AND NOT EXISTS (SELECT 1 FROM product_photos f WHERE f.product_id = p.id)""")
        print(f"empty products removed: {cur.rowcount:,}")
        conn.commit()
        print(f"matching took {(dt.datetime.now() - t0).seconds} s")
        for it in items:
            it.product_id = rid(it.product_id)
        regroup(conn, cur, items, by_id)
        report(cur)


def group_label(it, feat):
    nums = sorted(x.replace("p", "", 1) + "%" if x.startswith("p") else x for x in feat[2])
    variants = sorted(v.replace("flavour ", "") for v in feat[1])
    size = "po kg" if it.weighed else f"{it.size[1]:g} {it.size[0]}"
    return " ".join(sorted(feat[0]) + variants + nums + [size])[:120]


WORD_MIN = 5   # a word in fewer chain items than this is as likely a typing error itself


def store_catalog(conn, cur, items_of, reps, pieces, cats, fam):
    """What all the names together say about each product: its name, brand, size, pieces in the
    pack, category, number of chains, and family (the same thing in other pack sizes; the
    family's number is its lowest product id). Only products that changed are written, and many
    changes go in portions with a VACUUM between, so that the table does not double in size."""
    cur.execute("""CREATE TEMP TABLE cat_tmp (id int PRIMARY KEY, name text, brand text, size_amount numeric(12,3),
                   size_unit text, sold_by_weight boolean, cat smallint, family_id int, pack_count smallint, chains_n smallint)""")
    with cur.copy("COPY cat_tmp FROM STDIN") as cp:
        for k, r in reps.items():
            cp.write_row((k, r.name, r.brand or None, round(r.size[1], 3) if r.size else None, r.size[0] if r.size else None,
                          r.weighed, catalog.CAT_ID.get(cats[k]), fam.get(k), pieces[k] if pieces[k] > 1 else None,
                          len({it.chain for it in items_of[k]})))
    cols = "name, brand, size_amount, size_unit, sold_by_weight, cat, family_id, pack_count, chains_n"
    mine, new = (", ".join(f"{a}.{c}" for c in cols.split(", ")) for a in "pt")
    cur.execute(f"""DELETE FROM cat_tmp t USING products p WHERE p.id = t.id AND ({mine}) IS NOT DISTINCT FROM ({new})""")
    cur.execute("SELECT count(*), min(id), max(id) FROM cat_tmp")
    n, lo, hi = cur.fetchone()
    step = 40_000
    while n and lo <= hi:
        cur.execute(f"UPDATE products p SET ({cols}) = ROW({new}) FROM cat_tmp t WHERE p.id = t.id AND t.id >= %s AND t.id < %s",
                    (lo, lo + step))
        conn.commit()
        if n > step:
            conn.autocommit = True
            cur.execute("VACUUM products")
            conn.autocommit = False
        lo += step
    cur.execute("DROP TABLE cat_tmp")
    count = Counter(cats.values())
    cur.executemany("""INSERT INTO categories (id, department, code, name, products) VALUES (%s, %s, %s, %s, %s)
                       ON CONFLICT (id) DO UPDATE SET department = EXCLUDED.department, code = EXCLUDED.code,
                         name = EXCLUDED.name, products = EXCLUDED.products
                       WHERE categories IS DISTINCT FROM EXCLUDED""",
                    [(i, dep, code, name, count[code]) for i, dep, code, name in catalog.CATEGORIES])
    words = Counter(w for its in items_of.values() for it in its for w in set(re.findall(r"[a-z]{3,20}", fold(it.name))))
    cur.execute("CREATE TEMP TABLE words_tmp (word text PRIMARY KEY, n int) ON COMMIT DROP")
    with cur.copy("COPY words_tmp FROM STDIN") as cp:
        for w, c in words.items():
            if c >= WORD_MIN:
                cp.write_row((w, c))
    cur.execute("DELETE FROM search_words s WHERE NOT EXISTS (SELECT 1 FROM words_tmp t WHERE t.word = s.word)")
    # A count that moved a little changes nothing for the search.
    cur.execute("""INSERT INTO search_words SELECT word, n FROM words_tmp ON CONFLICT (word) DO UPDATE SET n = EXCLUDED.n
                   WHERE abs(search_words.n - EXCLUDED.n) > 0.3 * search_words.n""")
    conn.commit()
    print(f"product facts: {n:,} products changed; {sum(1 for c in cats.values() if c):,} of {len(cats):,} have a category; "
          f"{len(fam):,} in {len(set(fam.values())):,} pack families; {sum(1 for p in pieces.values() if p > 1):,} multipacks")


def regroup(conn, cur, items, by_id):
    """Rebuild the similar-product groups from all products, keeping group ids stable: a new
    group takes the id of the old group most of its products were in (users' lists keep g:<id>)."""
    t0 = dt.datetime.now()
    with awake(conn):
        vocab = SimilarVocab(items)
        items_of, reps, pieces, feats, cats = view(items, lambda it: it.product_id, vocab)
        chains_of = {k: {it.chain for it in v} for k, v in items_of.items()}
        fam = catalog.families(reps, items_of, cats=cats)
    store_catalog(conn, cur, items_of, reps, pieces, cats, fam)
    cur.execute("SELECT kind, item_id, candidate_item_id, status FROM product_match_review "
                "WHERE kind = 'similar' AND status <> 'open' ORDER BY id")
    rejected, accepted = set(), {}
    for _, a, b, status in cur.fetchall():
        pa, pb = by_id[a].product_id if a in by_id else None, by_id[b].product_id if b in by_id else None
        if pa is None or pb is None:
            continue
        if status == "rejected":
            rejected |= {(pa, pb), (pb, pa)}
        else:
            accepted[pa] = pb
    # Typical price per product (median effective price over its chain items' price groups), per
    # kg / litre / piece of its pack size; used to catch unit mix-ups inside a group.
    unit_price = {}
    for pid, pr in fetch_packed(
            cur, """SELECT c.product_id, percentile_cont(0.5) WITHIN GROUP
                           (ORDER BY coalesce(g.special_price, g.price))
                    FROM group_prices g JOIN chain_items c ON c.id = g.item_id
                    WHERE c.product_id IS NOT NULL GROUP BY c.product_id"""):
        pid = int(pid)
        it = reps.get(pid)
        amount = 1000 if it and it.weighed else (it.size[1] if it and it.size else None)
        if pr and amount:
            unit_price[pid] = float(pr) / amount
    with awake(conn):
        group, proposals, feats = build_similar(reps, vocab, rejected, accepted, chains_of,
                                                unit_price, feats=feats, cats=cats)
    members = defaultdict(list)
    for k, seed in group.items():
        members[seed].append(k)

    cur.execute("SELECT id, similar_group_id FROM products WHERE similar_group_id IS NOT NULL")
    old = dict(cur.fetchall())
    taken, gid_of_seed, new_seeds = set(), {}, []
    for seed in sorted(members, key=lambda s: -len(members[s])):
        votes = Counter(old[k] for k in members[seed] if k in old)
        for g, _ in votes.most_common():
            if g not in taken:
                taken.add(g)
                gid_of_seed[seed] = g
                break
        else:
            new_seeds.append(seed)
    if new_seeds:
        cur.execute("SELECT nextval('similar_groups_id_seq') FROM generate_series(1, %s)",
                    (len(new_seeds),))
        for seed, (g,) in zip(new_seeds, cur.fetchall()):
            gid_of_seed[seed] = g
    cur.execute("""CREATE TEMP TABLE sg_tmp (id int PRIMARY KEY, label text, size_amount numeric,
                   size_unit text, sold_by_weight boolean, seed_product_id int) ON COMMIT DROP""")
    with cur.copy("COPY sg_tmp FROM STDIN") as cp:
        for seed, g in gid_of_seed.items():
            it = reps[seed]
            cp.write_row((g, group_label(it, feats[seed]),
                          None if it.weighed else round(it.size[1], 3),
                          None if it.weighed else it.size[0], it.weighed, seed))
    cur.execute("""INSERT INTO similar_groups (id, label, size_amount, size_unit, sold_by_weight,
                                               seed_product_id)
                   SELECT id, label, size_amount, size_unit, sold_by_weight, seed_product_id FROM sg_tmp
                   ON CONFLICT (id) DO UPDATE SET label = EXCLUDED.label,
                     size_amount = EXCLUDED.size_amount, size_unit = EXCLUDED.size_unit,
                     sold_by_weight = EXCLUDED.sold_by_weight, seed_product_id = EXCLUDED.seed_product_id
                   WHERE (similar_groups.label, similar_groups.size_amount, similar_groups.size_unit,
                          similar_groups.sold_by_weight, similar_groups.seed_product_id)
                     IS DISTINCT FROM (EXCLUDED.label, EXCLUDED.size_amount, EXCLUDED.size_unit,
                          EXCLUDED.sold_by_weight, EXCLUDED.seed_product_id)""")
    cur.execute("""CREATE TEMP TABLE pg_tmp (id int PRIMARY KEY, gid int) ON COMMIT DROP""")
    with cur.copy("COPY pg_tmp FROM STDIN") as cp:
        for k in reps:
            seed = group.get(k)
            cp.write_row((k, gid_of_seed[seed] if seed is not None else None))
    cur.execute("""UPDATE products p SET similar_group_id = t.gid FROM pg_tmp t
                   WHERE p.id = t.id AND p.similar_group_id IS DISTINCT FROM t.gid""")
    changed = cur.rowcount
    cur.execute("""DELETE FROM similar_groups g WHERE NOT EXISTS
                     (SELECT 1 FROM products p WHERE p.similar_group_id = g.id)""")
    removed = cur.rowcount
    # price outliers first (score 0 but most important), then the best kind-word proposals
    proposals = sorted(proposals, key=lambda p: (len(p) < 4, -p[2]))[:MAX_PROPOSALS]
    cur.executemany("""INSERT INTO product_match_review(kind, item_id, candidate_item_id, score, reason)
                       VALUES ('similar', %s, %s, %s, %s)
                       ON CONFLICT (kind, item_id, candidate_item_id) DO NOTHING""",
                    [(reps[p[0]].id, reps[p[1]].id, p[2], p[3] if len(p) > 3 else "kind words partly differ")
                     for p in proposals if (p[0], p[1]) not in rejected and p[0] != p[1]])
    conn.commit()
    print(f"similar groups: {len(members):,} groups with {len(group):,} products "
          f"({len(new_seeds):,} new groups, {changed:,} products changed group, "
          f"{removed:,} groups emptied); {len(proposals):,} proposals for review; "
          f"{(dt.datetime.now() - t0).seconds} s")


def groups_report(n=60):
    """The similar groups stored in the database, printed like `groups DIR` (for the test log)."""
    with connect() as conn, conn.cursor() as cur:
        cur.execute("""SELECT c.id, c.chain_code, c.ean, c.name, c.brand, c.category, c.unit,
                              c.quantity, c.product_id, p.similar_group_id
                       FROM chain_items c JOIN products p ON p.id = c.product_id""")
        rows = cur.fetchall()
        cur.execute("SELECT id, seed_product_id FROM similar_groups")
        seed_of = dict(cur.fetchall())
        cur.execute("SELECT chain_code, count(*) FROM stores WHERE listed IS NOT NULL GROUP BY 1")
        n_stores = dict(cur.fetchall())
    items = [Item(*r[:9]) for r in rows]
    gid = {r[8]: r[9] for r in rows}
    vocab = SimilarVocab(items)
    # The same view of each product (words all its chains agree on, checked sizes) as the groups are made from.
    items_of, reps, _, all_feats, _ = view(items, lambda it: it.product_id, vocab)
    chains_of = {k: {it.chain for it in v} for k, v in items_of.items()}
    groups = defaultdict(list)
    for k in reps:
        if gid.get(k):
            groups[gid[k]].append(k)
    feats = {k: all_feats[k] for v in groups.values() for k in v if k in all_feats}
    # a group is shown under its most widely sold product
    members = {sorted(v, key=lambda k: -len(chains_of[k]))[0]: v for v in groups.values()}
    span = Counter(len(set().union(*(chains_of[k] for k in v))) for v in members.values())
    print(f"{len(reps):,} products; {sum(len(v) for v in members.values()):,} in "
          f"{len(members):,} similar groups (chains spanned: {dict(sorted(span.items()))})")
    # Rule check: within a group, every product has the seed's variants and a size within 15%.
    mixed = oversize = 0
    for g, v in groups.items():
        seed = seed_of.get(g)
        if seed not in all_feats:   # a group made by hand from the review table
            continue
        fs = all_feats[seed]
        mixed += sum(1 for k in v if k in feats and feats[k][1] != fs[1])
        oversize += sum(1 for k in v if not similar_size(reps[k], reps[seed]))
    print(f"rule check: products mixing variants with their group: {mixed}; "
          f"pack size outside 15% of the group: {oversize}")
    item_ids = defaultdict(list)
    for r in rows:
        item_ids[r[8]].append(r[0])

    def cover(keys):
        ids = [i for k in keys for i in item_ids[k]]
        with connect() as conn, conn.cursor() as cur:
            cur.execute("""SELECT chain_code, count(*) FROM stores
                           WHERE EXISTS (SELECT 1 FROM chain_items c WHERE c.id = ANY(%s)
                             AND c.chain_code = stores.chain_code AND on_list(listed, c.pos))
                           GROUP BY 1""", (ids,))
            got = dict(cur.fetchall())
        return ", ".join(f"{c} {got.get(c, 0)}/{n_stores[c]}" for c in sorted(n_stores))

    print_groups(reps, chains_of, members, feats, n, cover)


def report(cur):
    cur.execute("""SELECT count(*),
                          count(*) FILTER (WHERE n > 1),
                          count(*) FILTER (WHERE similar_group_id IS NOT NULL),
                          count(*) FILTER (WHERE sold_by_weight),
                          count(*) FILTER (WHERE private_label)
                   FROM (SELECT p.id, p.private_label, p.similar_group_id, p.sold_by_weight,
                                count(DISTINCT c.chain_code) AS n
                         FROM products p JOIN chain_items c ON c.product_id = p.id
                         GROUP BY p.id) x""")
    total, multi, in_group, weighed, private = cur.fetchone()
    print(f"products: {total:,}; sold by 2+ chains: {multi:,}; own brands: {private:,}; "
          f"in a similar group: {in_group:,}; sold per kg: {weighed:,}")
    cur.execute("""SELECT n, count(*) FROM (SELECT count(DISTINCT chain_code) n FROM chain_items
                   WHERE product_id IS NOT NULL GROUP BY product_id) x GROUP BY n ORDER BY n""")
    print("products by number of chains:", dict(cur.fetchall()))
    cur.execute("SELECT match_method, count(*) FROM chain_items GROUP BY 1 ORDER BY 1")
    print("chain items by match method:", dict(cur.fetchall()))
    cur.execute("SELECT kind, status, count(*) FROM product_match_review GROUP BY 1, 2 ORDER BY 1, 2")
    print("review table:", cur.fetchall())
    cur.execute("""SELECT count(*), coalesce(max(np), 0),
                          count(*) FILTER (WHERE nc >= 2), count(*) FILTER (WHERE nc >= 3),
                          count(*) FILTER (WHERE nc >= 4)
                   FROM (SELECT p.similar_group_id, count(DISTINCT p.id) np,
                                count(DISTINCT c.chain_code) nc
                         FROM products p JOIN chain_items c ON c.product_id = p.id
                         WHERE p.similar_group_id IS NOT NULL GROUP BY 1) x""")
    n, largest, c2, c3, c4 = cur.fetchone()
    print(f"similar groups: {n:,} (largest has {largest} products); spanning 2+ chains: {c2:,}, "
          f"3+ chains: {c3:,}, 4+ chains: {c4:,}")
    sizes = []
    for t in ("products", "similar_groups", "product_match_review", "product_photos"):
        cur.execute("SELECT pg_total_relation_size(%s)", (t,))
        sizes.append((t, cur.fetchone()[0]))
    cur.execute("SELECT pg_size_pretty(pg_database_size(current_database()))")
    print("sizes: " + ", ".join(f"{t} {b / 1e6:.1f} MB" for t, b in sizes)
          + f"; new tables together {sum(b for _, b in sizes) / 1e6:.1f} MB; "
            f"whole database {cur.fetchone()[0]}")


def check():
    """Rules the database must satisfy after a run; exits with an error otherwise."""
    problems = []
    with connect() as conn, conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM chain_items WHERE product_id IS NULL")
        n = cur.fetchone()[0]
        if n:
            problems.append(f"{n} chain items without a product")
        cur.execute("""SELECT c.id, c.chain_code, c.ean, c.name, c.brand, c.category, c.unit,
                              c.quantity, c.product_id, p.gtin, c.match_method
                       FROM chain_items c LEFT JOIN products p ON p.id = c.product_id""")
        rows = cur.fetchall()
        prod_gtin_chains = defaultdict(set)
        wrong_gtin = private_by_name = 0
        gtins_in = defaultdict(Counter)   # product -> barcodes of its items
        for r in rows:
            g = gtin(r[2])
            if g:
                gtins_in[r[8]][g] += 1
        for r in rows:
            it = Item(*r[:9])
            # A barcode may also follow an item that joined another product by name earlier.
            if it.gtin and r[9] != it.gtin and r[10] == "ean" and gtins_in[r[8]][it.gtin] < 2:
                wrong_gtin += 1
            if it.private and r[10] in ("name", "review"):
                private_by_name += 1
            if r[9]:
                prod_gtin_chains[r[9]].add(it.chain)
        by_gtin = defaultdict(set)
        for r in rows:
            g = gtin(r[2])
            if g:
                by_gtin[g].add(r[8])
        split = sum(1 for v in by_gtin.values() if len(v) > 1)
        if wrong_gtin:
            problems.append(f"{wrong_gtin} items matched by barcode to a product with another barcode")
        if split:
            problems.append(f"{split} barcodes spread over more than one product")
        if private_by_name:
            problems.append(f"{private_by_name} own-brand items matched by name")
        cur.execute("""SELECT count(*) FROM (SELECT product_id, chain_code FROM chain_items
                       WHERE match_method IN ('name', 'review')
                       GROUP BY 1, 2 HAVING count(*) > 1) x""")
        n = cur.fetchone()[0]
        if n:
            problems.append(f"{n} products got two items of one chain by name")
        cur.execute("SELECT count(*) FROM products p WHERE NOT EXISTS "
                    "(SELECT 1 FROM chain_items c WHERE c.product_id = p.id) AND NOT EXISTS "
                    "(SELECT 1 FROM product_photos f WHERE f.product_id = p.id)")
        n = cur.fetchone()[0]
        if n:
            problems.append(f"{n} empty products")
        print(f"checked {len(rows):,} chain items")
    for p in problems:
        print("PROBLEM:", p)
    if problems:
        sys.exit(f"{len(problems)} problems")
    print("all product checks passed")


def review(accept, reject, limit):
    with connect() as conn, conn.cursor() as cur:
        for rid_ in reject:
            cur.execute("""UPDATE product_match_review SET status = 'rejected', decided = current_date
                           WHERE id = %s RETURNING id""", (rid_,))
            print(f"rejected {rid_}" if cur.fetchone() else f"no proposal {rid_}")
        for rid_ in accept:
            cur.execute("""SELECT r.kind, a.id, a.product_id, a.chain_code, b.product_id
                           FROM product_match_review r
                           JOIN chain_items a ON a.id = r.item_id
                           JOIN chain_items b ON b.id = r.candidate_item_id
                           WHERE r.id = %s""", (rid_,))
            row = cur.fetchone()
            if not row:
                print(f"no proposal {rid_}")
                continue
            kind, item, pa, chain, pb = row
            if kind == "same":
                cur.execute("SELECT 1 FROM chain_items WHERE product_id = %s AND chain_code = %s",
                            (pb, chain))
                if cur.fetchone():
                    print(f"{rid_}: that product already has an item from {chain}; not merged")
                    continue
                cur.execute("UPDATE chain_items SET product_id = %s, match_method = 'review' "
                            "WHERE id = %s", (pb, item))
                cur.execute("""DELETE FROM products p WHERE id = %s AND NOT EXISTS
                                 (SELECT 1 FROM chain_items WHERE product_id = p.id)
                               AND NOT EXISTS (SELECT 1 FROM product_photos WHERE product_id = p.id)""",
                            (pa,))
            else:
                cur.execute("SELECT similar_group_id FROM products WHERE id = %s", (pb,))
                g = cur.fetchone()[0]
                if g is None:
                    cur.execute("""INSERT INTO similar_groups(label, seed_product_id)
                                   SELECT coalesce(norm_name, name), id FROM products WHERE id = %s
                                   RETURNING id""", (pb,))
                    g = cur.fetchone()[0]
                cur.execute("UPDATE products SET similar_group_id = %s WHERE id IN (%s, %s)", (g, pa, pb))
            cur.execute("UPDATE product_match_review SET status = 'accepted', decided = current_date "
                        "WHERE id = %s", (rid_,))
            print(f"accepted {rid_}")
        if not accept and not reject:
            cur.execute("""SELECT r.id, r.kind, r.score, r.reason, a.chain_code, a.name,
                                  b.chain_code, b.name
                           FROM product_match_review r
                           JOIN chain_items a ON a.id = r.item_id
                           JOIN chain_items b ON b.id = r.candidate_item_id
                           WHERE r.status = 'open' ORDER BY r.score DESC, r.id LIMIT %s""", (limit,))
            for r in cur.fetchall():
                print(f"{r[0]:>7} {r[1]:<10} {r[2]:.2f} [{r[3]}] {r[4]}: {r[5]}  <>  {r[6]}: {r[7]}")
        conn.commit()


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--rematch-all", action="store_true")
    r.add_argument("--regroup", action="store_true", help="rebuild similar groups even if nothing changed")
    sub.add_parser("groups-report", help="similar groups in the database, for checking by hand")
    v = sub.add_parser("review")
    v.add_argument("--accept", type=int, nargs="*", default=[])
    v.add_argument("--reject", type=int, nargs="*", default=[])
    v.add_argument("--limit", type=int, default=50)
    sub.add_parser("stats")
    sub.add_parser("check")
    e = sub.add_parser("evaluate")
    e.add_argument("dir")
    g = sub.add_parser("groups")
    g.add_argument("dir")
    g.add_argument("--n", type=int, default=60)
    c = sub.add_parser("catalog")
    c.add_argument("dir")
    c.add_argument("--n", type=int, default=60)
    s = sub.add_parser("sample")
    s.add_argument("dir")
    s.add_argument("--n", type=int, default=40)
    a = ap.parse_args()
    if a.cmd == "run":
        run(a.rematch_all, a.regroup)
    elif a.cmd == "groups-report":
        groups_report()
    elif a.cmd == "review":
        review(a.accept, a.reject, a.limit)
    elif a.cmd == "stats":
        with connect() as conn, conn.cursor() as cur:
            report(cur)
    elif a.cmd == "check":
        check()
    elif a.cmd == "groups":
        similar_offline(a.dir, a.n)
    elif a.cmd == "catalog":
        catalog_offline(a.dir, a.n)
    elif a.cmd == "evaluate":
        evaluate(a.dir)
    else:
        sample(a.dir, a.n)


if __name__ == "__main__":
    main()
