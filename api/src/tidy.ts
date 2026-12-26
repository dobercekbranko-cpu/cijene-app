// Shops write names for their tills: "MLIJEKO UHT 2,8% 1L SOLE", "... s čepom_OC", "ILICA 201".
// These functions make them readable. They only change how text looks, never which product it is,
// and nothing is written back to the database.

const LETTER = /\p{L}/u;
const fold = (s: string) => s.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const upperFirst = (s: string) => s.replace(/\p{L}/u, (c) => c.toUpperCase());

/** Written in capitals: enough letters to tell, and at most one in ten is small ("1 l", "x"). */
function shouting(s: string, atLeast = 4): boolean {
  const letters = [...s.replace(/\d ?(kom|kg|dag|gr|g|ml|dl|cl|l|cm|mm|sl|-sl|-?sloj[a-z]*)(?![\p{L}\d])/giu, "")].filter((c) => LETTER.test(c));
  if (letters.length < atLeast) return false;
  const small = letters.filter((c) => c !== c.toUpperCase()).length;
  return small / letters.length <= 0.1;
}

// Stay in capitals inside a name that was all capitals.
const KEEP = new Set(["UHT", "LED", "USB", "TV", "XL", "XXL", "XXXL", "UV", "SPF", "PVC", "BBQ", "XS", "WC", "HD", "NBA", "BMW", "HDMI", "AA", "AAA", "BCAA", "DVD", "IQF"]);
// Makers whose names stand in many product names while the brand field says something else
// ("Juha Fini Mini ... PODRAVKA" has the brand Fini Mini). Only words that mean nothing else.
const MAKERS = new Set(
  ("podravka vindija dukat ledo kras zvijezda franck gavrilovic pivac belje cekin zott alpro milka nestle maggi barilla nivea dove rexona " +
    "paloma perfex aviko mccain colgate palmolive pampers ariel persil faks ornel saponia violeta zewa somat domestos cedevita jamnica cetina juicy vindi " +
    "fructal maraska badel zdenka meggle president philadelphia ferrero nutella kinder haribo oetker dolcela lino argeta koketa kandit " +
    "zvecevo koestlin barcaffe nescafe jacobs lavazza thomy heinz knorr vegeta kotanyi safram naturavita agristar becutan " +
    "garnier loreal schauma syoss gliss pantene elseve gillette whiskas felix friskies pedigree orbit pringles chio lorenz kviki " +
    "jaffa bambi ragusa delamaris podlogar perutnina babic coca cola fanta sprite pepsi schwepps cockta " +
    "ozujsko karlovacko heineken giana bonduelle frikom sljeme vrbovec bregov").split(" "),
);
const UNITS = "kg|dag|gr|g|ml|dl|cl|l|kom|cm|mm";
const UNIT_AFTER_NUMBER = new RegExp(String.raw`(\d)\s?(${UNITS})(?![\p{L}\d])`, "giu");

/** "1,000 L" is one litre, "0,500 KG" half a kilo: no zeros after the comma that say nothing. */
const trimZeros = (s: string) =>
  s.replace(/(\d+),(\d*?)0+(?=\s?(?:kg|l)(?![\p{L}\d]))/giu, (_m, a, b) => (b ? `${a},${b}` : a));

function lowerWord(word: string, brandWords: Set<string>): string {
  const bare = word.replace(/[^\p{L}\d]/gu, "");
  if (!bare || KEEP.has(bare)) return word;
  if (/\d/.test(bare) && !/^\d+(?:[.,x]\d+)*$/i.test(bare)) return word; // "ZF30", "B12"
  if (/^[BCDEM]$/.test(bare) || (bare === "L" && bare === word)) return word; // size M eggs, vitamin C
  // Two or three consonants are an abbreviation ("PVC", "KTC"), except "SL.", "SV." and the like.
  if (bare.length > 1 && bare.length <= 3 && !/[AEIOURaeiour]/.test(bare) && !word.includes(".")) return word;
  const low = word.toLowerCase();
  return brandWords.has(fold(bare)) || MAKERS.has(fold(bare)) ? upperFirst(low) : low;
}

/** A product name as a person would write it. `brand` keeps its capital letter. */
export function tidyName(name: string | null, brand?: string | null): string | null {
  if (!name) return name;
  let s = name.replace(/_+[A-Z0-9]{1,4}\s*$/, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return name;
  s = s.replace(/(\p{L}{2})\.(?=\p{L}{2}|\d)/gu, "$1. "); // "Križ.mljekara", "Dr.Oetker", "PAK.600G"
  s = s.replace(/(\p{L}{3})(?=\d+(?:[.,]\d+)?\s?(?:kg|g|ml|l)(?![\p{L}\d]))/giu, "$1 "); // "Alpine190g"
  s = s.replace(/(\d)\.(\d+) ?%/g, "$1,$2%");
  s = s.replace(/\s+pak\.?$/iu, ""); // "packed" says nothing at the end of a name
  if (shouting(s)) {
    const brandWords = new Set((brand ?? "").split(/[^\p{L}\d]+/u).filter((w) => w.length > 2).map(fold));
    s = upperFirst(s.split(" ").map((w) => lowerWord(w, brandWords)).join(" "));
    // "s budget" → "S Budget", "k plus" → "K Plus"
    const parts = (tidyBrand(brand ?? null) ?? "").split(/[\s-]+/).filter((w) => /^[\p{L}\d]+$/u.test(w));
    if (parts.length > 1) {
      const inName = new RegExp(String.raw`(?<![\p{L}\d])${parts.join("([ -]+)")}(?![\p{L}\d])`, "giu");
      s = s.replace(inName, (_m, ...gaps) => parts.map((w, i) => (i ? gaps[i - 1] : "") + w).join(""));
    }
  }
  // "rinfuza" (sold loose), as the chains shorten it, says nothing next to "po kg".
  s = s.replace(/(?<=\p{L}[\p{L} ]*) (rinf(uza)?|rfuz|rfz|rfs)\b\.?( kg\b)?/giu, "").trim() || s;
  s = trimZeros(s).replace(UNIT_AFTER_NUMBER, (_m, d, u) => `${d} ${u.toLowerCase() === "gr" ? "g" : u.toLowerCase()}`);
  return s;
}

// What some chains write in the brand field instead of a brand.
const NOT_BRANDS = new Set(["skladiste", "povrce", "voce", "voce i povrce", "dobavljac", "ostalo", "razno", "nepoznato", "bez branda", "bez brenda", "no brand", "nema"]);

/** "DUKAT" → "Dukat"; short names ("KTC", "AIA") stay as they are. */
export function tidyBrand(brand: string | null): string | null {
  if (!brand) return null;
  // Stray marks around it go too: "`Z bregov", "'Kraš", "Podravka *".
  const s = brand.replace(/\s+/g, " ").replace(/^[^\p{L}\d]+|[^\p{L}\d.!)®™&+]+$/gu, "");
  if (!/\p{L}{2}|\p{L}.*\d|\d.*\p{L}/u.test(s)) return null; // "#", "-", "0"
  if (NOT_BRANDS.has(fold(s))) return null;
  // The company form is judged on its own: "LUNETA d.o.o." is written in capitals too.
  const [, own = s, form = ""] = s.match(/^(.*?)([\s,]+(?:j\.? ?)?d\.? ?(?:o\.? ?o|d)\b\.?)$/iu) ?? [];
  if (!shouting(own)) return s;
  return own.replace(/\p{L}+/gu, (w) => (w.length <= 3 ? w : w[0] + w.slice(1).toLowerCase())) + form;
}

const SMALL_WORDS = new Set(["i", "u", "na", "bb", "od", "do", "kod", "za"]);

/** "ILICA 201" → "Ilica 201", "ZAGREB" → "Zagreb". */
export function tidyPlace(text: string | null): string | null {
  if (!text) return text;
  const s = text.replace(/\s+/g, " ").trim();
  if (!shouting(s, 3)) return s || null; // "KRK" is a town, not an abbreviation
  let first = true;
  return s.replace(/[\p{L}\d]+/gu, (w) => {
    const start = first;
    first = false;
    if (/^\d/.test(w)) return w; // "12A"
    if (/^[IVX]{2,}$/.test(w)) return w; // "Ivana Pavla II"
    const low = w.toLowerCase();
    return !start && SMALL_WORDS.has(low) ? low : low[0].toUpperCase() + low.slice(1);
  });
}

export interface Size {
  quantity: string | null;
  unit: string | null;
}
const plain = (n: number) => String(Math.round(n * 1000) / 1000);

/** A pack size from the matched product (g, ml or pieces): 1000 ml → 1 l. One piece says nothing. */
export function niceSize(amount: number | null, unit: string | null): Size | null {
  if (!amount || amount <= 0 || !unit) return null;
  if (unit === "g") return amount >= 1000 ? { quantity: plain(amount / 1000), unit: "kg" } : { quantity: plain(amount), unit: "g" };
  if (unit === "ml") return amount >= 1000 ? { quantity: plain(amount / 1000), unit: "l" } : { quantity: plain(amount), unit: "ml" };
  if (unit === "kom") return amount === 1 ? { quantity: null, unit: null } : { quantity: plain(amount), unit: "kom" };
  return null;
}

const TO_BASE: Record<string, [number, string]> = {
  kg: [1000, "g"], dag: [10, "g"], g: [1, "g"], gr: [1, "g"],
  l: [1000, "ml"], dl: [100, "ml"], cl: [10, "ml"], ml: [1, "ml"], kom: [1, "kom"],
};

/** The same from what a chain wrote ("1,000 L" and "L", "1 l (1 L)", "KOM"). */
export function parseSize(quantity: string | null, unit: string | null): Size {
  const text = `${quantity ?? ""} ${unit ?? ""}`.trim().toLowerCase();
  const m = text.match(new RegExp(String.raw`(\d+(?:[.,]\d+)?)\s*(${UNITS})(?![\p{L}\d])`, "iu"));
  const base = m ? TO_BASE[m[2]] : undefined;
  if (m && base) {
    let n = Number(m[1].replace(",", "."));
    if (base[0] === 1 && /[.,]\d{3}$/.test(m[1]) && n < 10 && base[1] !== "kom") n *= 1000; // "1.000 g"
    const nice = niceSize(n * base[0], base[1]);
    if (nice) return nice;
  }
  return { quantity: null, unit: null };
}

/** "mlijeko uht 2.8% 1000 ml" → "Mlijeko UHT 2,8%, 1 l". The product's own name gives back č, ć, š, ž, đ. */
export function tidyLabel(label: string | null, productName?: string | null): string | null {
  if (!label) return null;
  const own = new Map<string, string>();
  for (const w of (productName ?? "").toLowerCase().split(/[^\p{L}\d%]+/u)) if (w) own.set(fold(w), w);
  let text = label.trim();
  let size = "";
  if (text.endsWith(" po kg")) {
    text = text.slice(0, -6);
    size = "po kg";
  } else {
    const m = text.match(/^(.*?)\s*(\d+(?:\.\d+)?) (g|ml|kom)$/);
    if (m) {
      const nice = niceSize(Number(m[2]), m[3]);
      text = m[1];
      size = nice?.quantity ? `${nice.quantity.replace(".", ",")} ${nice.unit}` : "";
    }
  }
  const words = text.split(/\s+/).filter(Boolean).map((w) => {
    if (/^\d+(\.\d+)?%$/.test(w)) return w.replace(".", ",");
    if (KEEP.has(w.toUpperCase())) return w.toUpperCase();
    return own.get(w) ?? w;
  });
  const out = [upperFirst(words.join(" ")), size].filter(Boolean).join(", ");
  return out || null;
}
