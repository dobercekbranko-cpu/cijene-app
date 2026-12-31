// SQL for each endpoint (contract v1.1). Everything is read-only.
//
// Products: chain_items rows (one per chain product) are linked to one shared product
// (products.id, key p:<id>) by match_products.py; similar products share products.similar_group_id
// (key g:<id>). ean:<barcode> and item:<chain_items.id> keys are aliases resolved to a product.
//
// Speed rules:
// * Location searches first pick nearby stores with ST_DWithin (GiST index on stores.location),
//   then read prices only for those stores.
// * "Does this store list this product?" is one bit of stores.listed, at the product's place
//   chain_items.pos. The nearby stores' lists are unpacked once (near_lists), not per product.
//   Own prices use the intarray extension (api/sql/api_indexes.sql).
// * Prices are read straight from the tables behind the store_prices view (same rule: group
//   price unless the store has an exception), only for the products asked for.
// * Numbers are cast to float8 and dates to text, so the driver returns plain JSON values.

import { niceSize, parseSize, tidyBrand, tidyLabel, tidyName, tidyPlace, type Size } from "./tidy";
import type { Sql } from "./db";
import type { BasketItem, Place, ProductKey } from "./validate";

const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------- stores

export interface StoreOut {
  id: number;
  chain: string;
  chain_name: string;
  type: string | null;
  address: string | null;
  city: string | null;
  lat: number;
  lon: number;
  distance_km: number;
  location_precision: string;
  price_date: string | null;
  hours: string | null;
}

/** CTE "near": stores with a known location within the radius (optionally some chains only), or
 *  exactly the shops the person picked, however far they are. */
function nearCte(sql: Sql, p: Place, chains: string[] | null = p.chains) {
  return sql`
  near AS (
    SELECT s.id, s.chain_code, s.price_group_id, s.type, s.address, s.city,
           ST_Y(s.location::geometry)::float8 AS lat,
           ST_X(s.location::geometry)::float8 AS lon,
           (ST_Distance(s.location, pt.g) / 1000.0)::float8 AS distance_km,
           coalesce(s.geocode_level, 'address') AS location_precision,
           s.last_seen::text AS price_date,
           CASE WHEN s.hours_seen > current_date - 60 THEN s.hours END AS hours
    FROM stores s,
         (SELECT ST_SetSRID(ST_MakePoint(${p.lon}::float8, ${p.lat}::float8), 4326)::geography AS g) pt
    WHERE s.location IS NOT NULL
      AND coalesce(s.geocode_level, 'address') IN ('address', 'street', 'town')
      AND ${p.stores
        ? sql`s.id = ANY(string_to_array(${p.stores.join(",")}, ',')::int[])`
        : sql`ST_DWithin(s.location, pt.g, ${p.radiusKm * 1000}::float8)`}
      ${chains ? sql`AND s.chain_code = ANY(string_to_array(${chains.join(",")}, ','))` : sql``}
  )`;
}

/**
 * CTEs chain_cand, found, priced. Needs CTEs "near" and "cand" (columns item_id, chain_code).
 * priced = available price of each candidate item in each nearby store that lists it.
 */
function pricedCtes(sql: Sql) {
  return sql`
  chain_cand AS (
    SELECT chain_code, array_agg(DISTINCT item_id ORDER BY item_id) AS ids FROM cand GROUP BY chain_code
  ),
  places AS MATERIALIZED (
    SELECT ci.id AS item_id, ci.chain_code, ci.pos FROM chain_items ci WHERE ci.id IN (SELECT item_id FROM cand)
  ),
  ${nearLists(sql, sql`n.chain_code IN (SELECT chain_code FROM cand)`)},
  -- MATERIALIZED: worked out once. Otherwise PostgreSQL can repeat it for every store it joins to.
  found AS MATERIALIZED (
    SELECT l.id AS store_id, l.price_group_id, l.distance_km, l.location_precision, p.item_id,
           coalesce(on_list(l.sold_out, p.pos), false) AS out_of_stock
    FROM near_lists l
    JOIN places p ON p.chain_code = l.chain_code
    WHERE on_list(l.listed, p.pos)
  ),
  -- Nearby stores' own prices (where they differ from the group), taken out of the store lists of
  -- price_variants once, so that a big basket does not search those lists store by store.
  chain_near AS (
    SELECT chain_code, array_agg(id ORDER BY id) AS ids FROM near GROUP BY chain_code
  ),
  own AS MATERIALIZED (
    SELECT u.store_id, v.item_id, v.price, v.unit_price, v.special_price, v.anchor_price, v.best_price_30, v.sale_type
    FROM chain_cand cc
    JOIN chain_near cn ON cn.chain_code = cc.chain_code
    CROSS JOIN LATERAL unnest(cc.ids) AS i(item_id)
    JOIN price_variants v ON v.item_id = i.item_id
    CROSS JOIN LATERAL unnest(v.store_ids & cn.ids) AS u(store_id)
  ),
  priced AS (
    SELECT f.store_id, f.distance_km, f.location_precision, f.item_id,
           CASE WHEN e.store_id IS NULL THEN g.price         ELSE e.price         END::float8 AS price,
           CASE WHEN e.store_id IS NULL THEN g.special_price ELSE e.special_price END::float8 AS special_price,
           CASE WHEN e.store_id IS NULL THEN g.unit_price    ELSE e.unit_price    END::float8 AS unit_price,
           CASE WHEN e.store_id IS NULL THEN g.anchor_price  ELSE e.anchor_price  END::float8 AS anchor_price,
           CASE WHEN e.store_id IS NULL THEN g.best_price_30 ELSE e.best_price_30 END::float8 AS best_price_30,
           CASE WHEN e.store_id IS NULL THEN g.sale_type     ELSE e.sale_type     END AS sale_type,
           NOT f.out_of_stock AS available
    FROM found f
    JOIN group_prices g ON g.group_id = f.price_group_id AND g.item_id = f.item_id
    LEFT JOIN own e ON e.store_id = f.store_id AND e.item_id = f.item_id
  )`;
}

/** CTE near_lists: the product lists of nearby stores, unpacked (|| makes a plain copy). */
function nearLists(sql: Sql, only: any) {
  return sql`near_lists AS MATERIALIZED (
    SELECT n.id, n.chain_code, n.price_group_id, n.distance_km, n.location_precision, s.listed || ''::bytea AS listed, s.sold_out || ''::bytea AS sold_out
    FROM near n JOIN stores s ON s.id = n.id WHERE ${only}
  )`;
}

/** Price per kg / litre / piece of a priced row (pr) for its product (columns in c). */
function perUnit(sql: Sql) {
  return sql`(CASE WHEN c.sold_by_weight THEN coalesce(pr.special_price, pr.price)
              WHEN c.size_amount > 0 AND c.size_unit IN ('g', 'ml')
                THEN coalesce(pr.special_price, pr.price) * 1000.0 / c.size_amount
              WHEN c.size_amount > 0 THEN coalesce(pr.special_price, pr.price) / c.size_amount
              ELSE coalesce(pr.unit_price, pr.special_price, pr.price) END)::float8`;
}

function storeOut(r: any): StoreOut {
  return {
    id: r.id,
    chain: r.chain_code,
    chain_name: r.chain_name,
    type: r.type || null,
    address: tidyPlace(r.address || null),
    city: tidyPlace(r.city || null),
    lat: Math.round(r.lat * 1e6) / 1e6,
    lon: Math.round(r.lon * 1e6) / 1e6,
    distance_km: round2(r.distance_km),
    location_precision: r.location_precision,
    price_date: r.price_date,
    hours: r.hours ?? null,
  };
}

// ---------------------------------------------------------------- products

/** Select list and joins giving a product's display fields (needs products aliased p). */
function productSelect(sql: Sql) {
  return sql`p.id AS pid, p.name AS p_name, p.brand AS p_brand, p.gtin AS p_gtin,
             p.similar_group_id AS p_group, sg.label AS p_group_label, p.sold_by_weight AS p_per_kg,
             p.size_amount::float8 AS p_size_amount, p.size_unit AS p_size_unit,
             p.family_id AS p_family, p.pack_count AS p_pack_count, cg.code AS p_category, pq.quantity AS p_quantity, pq.unit AS p_unit,
             img.image_url, img.thumb_url, img.source AS image_source, img.licence AS image_licence,
             img.source_page AS image_page`;
}
function productJoins(sql: Sql) {
  return sql`
    LEFT JOIN similar_groups sg ON sg.id = p.similar_group_id
    LEFT JOIN categories cg ON cg.id = p.cat
    LEFT JOIN LATERAL (SELECT quantity, unit FROM chain_items
                       WHERE product_id = p.id ORDER BY chain_code, id LIMIT 1) pq ON true
    LEFT JOIN LATERAL (SELECT image_url, thumb_url, source, licence, source_page
                       FROM product_image WHERE product_id = p.id) img ON true`;
}

const SOURCE_NAMES: Record<string, string> = { openfoodfacts: "Open Food Facts", openbeautyfacts: "Open Beauty Facts", openpetfoodfacts: "Open Pet Food Facts", openproductsfacts: "Open Products Facts", manufacturer: "proizvođač" };

function imageCredit(r: any): string | null {
  if (!r.image_url) return null;
  const src: string = r.image_source ?? "";
  const name = SOURCE_NAMES[src] ?? (src.startsWith("retailer:") ? src.slice(9).replace(/^./, (c) => c.toUpperCase()) : src);
  return `${name}${r.image_licence ? ` (${r.image_licence})` : ""}`;
}

export function unitPricePer(perKg: boolean | null, sizeUnit: string | null): "kg" | "l" | "kom" | null {
  if (perKg || sizeUnit === "g") return "kg";
  if (sizeUnit === "ml") return "l";
  if (sizeUnit === "kom") return "kom";
  return null;
}

/** Pack size: from the matched product when known, else from what the chain wrote. Weighed goods: "kg". */
function sizeOut(perKg: boolean | null, amount: number | null, unit: string | null, rawQuantity: string | null, rawUnit: string | null): Size {
  if (perKg) return { quantity: null, unit: "kg" };
  return niceSize(amount, unit) ?? parseSize(rawQuantity, rawUnit);
}

function productOut(r: any) {
  return {
    key: `p:${r.pid}`,
    ean: r.p_gtin ?? null,
    name: tidyName(r.p_name, r.p_brand),
    brand: tidyBrand(r.p_brand),
    ...sizeOut(r.p_per_kg, r.p_size_amount, r.p_size_unit, r.p_quantity, r.p_unit),
    image_url: r.image_url ?? null,
    thumb_url: r.thumb_url ?? null,
    image_credit: imageCredit(r),
    image_source_page: r.image_url ? r.image_page ?? null : null,
    similar_group: r.p_group ? `g:${r.p_group}` : null,
    similar_group_label: tidyLabel(r.p_group_label ?? null, r.p_name),
    per_kg: !!r.p_per_kg,
    unit_price_per: unitPricePer(r.p_per_kg, r.p_size_unit),
    family: r.p_family ? `f:${r.p_family}` : null,
    pack_count: r.p_pack_count ?? null,
    category: r.p_category ?? null,
  };
}

export interface Resolved {
  key: ProductKey;
  pid: number | null; // the product (null for g: keys and unknown keys)
  gid: number | null; // its similar group (or the g: group)
  name: string | null; // product name or group label (null when unknown)
}

/** Turn client keys into product / group ids. Unknown keys get pid = gid = null. */
export async function resolve(sql: Sql, keys: ProductKey[]): Promise<Resolved[]> {
  const json = JSON.stringify(keys.map((k, i) => ({ i, kind: k.kind, val: k.val })));
  const rows = await sql`
    SELECT r.i, p.id AS pid,
           CASE WHEN r.kind = 'g' THEN sg.id ELSE p.similar_group_id END AS gid,
           CASE WHEN r.kind = 'g' THEN sg.label ELSE p.name END AS name
    FROM jsonb_to_recordset(${json}::text::jsonb) AS r(i int, kind text, val text)
    LEFT JOIN LATERAL (
      SELECT CASE r.kind
        WHEN 'p'    THEN (SELECT id FROM products WHERE id = r.val::int)
        WHEN 'item' THEN (SELECT product_id FROM chain_items WHERE id = r.val::int)
        WHEN 'ean'  THEN coalesce(
          (SELECT product_id FROM chain_items WHERE ean = r.val AND product_id IS NOT NULL ORDER BY id LIMIT 1),
          (SELECT id FROM products WHERE gtin = r.val),
          (SELECT id FROM products WHERE gtin = lpad(r.val, 13, '0')))
      END AS pid) x ON true
    LEFT JOIN products p ON p.id = x.pid
    LEFT JOIN similar_groups sg ON sg.id = CASE WHEN r.kind = 'g' THEN r.val::int END
    ORDER BY r.i`;
  return rows.map((r: any) => ({ key: keys[r.i], pid: r.pid ?? null, gid: r.gid ?? null, name: keys[r.i].kind === "g" ? tidyLabel(r.name ?? null) : tidyName(r.name ?? null) }));
}

export async function product(sql: Sql, pid: number) {
  const rows = await sql`SELECT ${productSelect(sql)} FROM products p ${productJoins(sql)} WHERE p.id = ${pid}::int`;
  return rows.length ? productOut(rows[0]) : null;
}

// ---------------------------------------------------------------- meta

export async function meta(sql: Sql) {
  const rows = await sql`
    SELECT c.code, c.name, count(s.id)::int AS stores, max(s.last_seen)::text AS price_date
    FROM chains c LEFT JOIN stores s ON s.chain_code = c.code
    GROUP BY c.code, c.name
    ORDER BY c.code`;
  const dates = rows.map((r: any) => r.price_date).filter(Boolean).sort();
  return {
    latest_price_date: dates.length ? dates[dates.length - 1] : null,
    data_credit: "Podaci: Cijene.dev",
    chains: rows.map((r: any) => ({ code: r.code, name: r.name, stores: r.stores, price_date: r.price_date })),
  };
}

// ---------------------------------------------------------------- search

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);

// Non-food products (sun lotion, body milk, shampoo, detergent...) are listed after food, so
// "mlijeko" shows milk before "Mlijeko za sunčanje". Nothing is hidden. Only Kaufland sends a
// category (about half its items, checked 5 Dec 2026); for the rest, words in the folded name
// (lowercase, no č/ć/š/ž/đ) decide. "sun" and "krema za" alone are avoided: they catch Capri-Sun,
// "u sun. ulju" (sunflower oil) and "krema za kolače" (checked on all names of 3 Dec 2026).
export const FIRST_NON_FOOD = 101; // categories.id: nappies and baby care, hygiene, household, pets, other (catalog.py)
export const NON_FOOD_CATEGORIES = ["KOZMETIKA", "SREDSTVA ZA ČIŠĆENJE", "PROIZVODI ZA KUĆANSTVO", "TOALETNE POTREPŠTINE"];
export const NON_FOOD_WORDS = [
  "za suncan", "nakon sun", "poslije sun", String.raw`posl\.? ?sun`, String.raw`\mza sun\.`, "sun kiss", "sun care", "sunlove", String.raw`\mspf`,
  String.raw`\mzf ?[0-9]`, String.raw`\mlf ?[0-9]`, "nivea", "becutan", "garnier", "ambre sol", "afrodita",
  "ecran", "za tijelo", "za lice", "za kosu", "za ruke", "sampon", "regenerator za", "gel za tus", "tus gel",
  "losion", "deterdzent", "omeksivac", "pasta za zube", "dezodor", "antiperspir",
  "za pranje", "za sude", "za ciscenje", "pelene", "toaletni papir", "vlazne maramice", "za brijanje", "parfem",
  // Abbreviated and brand forms (checked against Kaufland's KOZMETIKA items, 5 Dec 2026):
  "spf", String.raw`\mza ti(j|\.)`, String.raw`\mza cis(c|\.)`, String.raw`\mza sunc\.`, String.raw`mlije?\.? ?sunc`, "kupka", "sapun", "zubn",
  "za zube", "cetkica", "dezod", String.raw`\mdeo\M`, "britvic", "brijac", "maskara", "puder",
  "za nokte", "lak za", "za usne", "balzam za", "maramice", "eveline", "essence", "gillette", "wilkinson",
  "colgate", "palmolive", String.raw`\maxe\M`, "airwick", "glade", "borotalco", "loreal", "l`oreal", "biobaza",
  "melem", "lactovit", String.raw`\mbev\.`,
  // Kitchen tools, toys, papers and appliances that share words with food (live scan, 5 Dec 2026):
  String.raw`igracka(?!.*(cok|bombon))`, String.raw`\mlego\M`, "tjednik", "novine", "drustvena igr", "igra drustv", "casopis", "toster", String.raw`pizza pec\M`, String.raw`\mpec za`, "rezac",
  "presa za", "gnjecilo", "pinceta", "tanjur za", String.raw`^tanjur`, "grizalo", String.raw`\mboj[ae] za jaj`, "posuda za", String.raw`\mnoz\M`,
  "daska za", "zdjela", String.raw`\mtava\M`, "lonac", "spuzv", "vrecice za", "svijec", "baterij", "dudica",
  "drven", String.raw`\mdrv\M`, "neopren", "nozic", "pljoska riba", "kolut riba", "voli voli", String.raw`\mrpc\M`, "mad man",
  // Pet food: food, but not for people searching for fish or meat.
  String.raw`\mhra(na|\.)? ?(za )?(mac|pse\M|pas\M|ps\.)`, String.raw`\mza (macke|mace|pse|pas)\M`, "whiskas", "felix",
  "pedigree", "friskies", "purina", "kitty", "my pets", "wanpy", "macj", "psec", "napuhan", String.raw`\mdarl\.`,
  // Easter decorations named "JAJA DEKO...", "JAJA U TUBI", "SET JAJA PVC" (checked on all names of
  // 3 Dec 2026: 140 decorations caught, every fresh, boiled and chocolate egg left as food).
  String.raw`^(set |uskr[a-z]*\.? ?deko[a-z]* -? ?(set )?)?jaj[ae]? (deko|set|pvc|staklen|plasticn|s vezicama|s ukras|bijela s ukras|za oslik|u boji|u kosar|u kutij|u jaju|u tubi|u gnijezd|na stap|sjajn|mini u vre|veseli|zlatn|mat\M|oslikan|uskrsn[a-z]* (6|12|u tubi|u kutij|od pjen)|de |ker |plas|stak|stiropor|metal|ukras|papir|perla|prug|dolomit|visec|zecevi|u vrec|sarena - set|raz boja|prirod boja|mix pjena|zl.bij|s kokos|s proljetn|[0-9.]+ ?cm|prepel deko|iznenad|surprise|dino |(cm )?za caj)`,
  String.raw`\mdekoracij[a-z]* (za |mix )?jaj`, "za dekoraciju uskrsnj", String.raw`\muskr[a-z.]* ?deko`,
].join("|");

// Croatian endings: "jabuke" should find "Jabuka", "kruh" should find "kruha". Words of 5+
// letters ending in a vowel are matched without that vowel; a whole-word match allows the
// usual endings, so "tost" does not count "Toster" and "meso" does not count "Jameson".
const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const stem = (w: string) => (w.length >= 5 && /^[a-z]+[aeiou]$/.test(w) ? w.slice(0, -1) : w);
// No "o" ending for unchanged words ("med" must not count "medo"); a shortened word gets its
// own last vowel back ("mlijek" + "o").
const ENDINGS = "a|e|i|u|om|em|im|ama|ima|ov|ovi|eve|ju";
const wholeWord = (w: string) => {
  const s = stem(w);
  const ends = s === w ? ENDINGS : ENDINGS + "|" + w.slice(-1);
  return String.raw`\m` + reEscape(s) + "(" + ends + ")?" + String.raw`\M`;
};
// The searched word right after one of these ("boje za jaja", "sok od jabuke", "tuna u ulju",
// "tanjur za 12 jaja", "čokolada s alpskim mlijekom") describes what an item is for or made of,
// not what it is. One describing word (ending -im/-om/-og/-ih/-e/-a, or shortened: "majoneza od
// svj. jaja") may stand in between.
const AFTER_SMALL_WORD = String.raw`(^| )(za|od|s|sa|u|i|na|bez)\.? ([0-9]+ |[a-z]+(im|om|og|ih|e|a)\.? |[a-z]+\. ?)?`;
// Snacks and sweets carry other foods' names as a flavour ("čips paprika", "kreker sir", "puding
// vanilija", "flips kikiriki"): unless the search asks for them, they come after the food itself.
// Also chocolate ("Čoksa čokolada mlijeko", "Smarties figura"), pasta ("Tijesto fuži jaja"), soups ("Juha s griz okruglicama"), milk desserts, beer ("Pivo Zlatni Med.") and baby
// formula ("Mlijeko zamj. NAN Optipro", "Hrana za dojenčad"), checked on all names of 3 Dec 2026.
const CARRIERS = String.raw`cips|chips|flips|smoki|kreker|cracker|grickalic|kokice|pringles|bombon|zvakac|lizalic|puding|draze|plocic|formul|kasic|noodles|bebimil|aptamil|bebivita|hipp|frutek|juh[aeiu]\M|desert|piv[aou]\M|zamj|zam\.|optipro|nan\M|dojenc|humana|milupa|tijest|tjestenin|rezanc|mlinc|fuzi\M|njok|cokol|figur`;
export const FLAVOUR_CARRIERS = String.raw`\m(` + CARRIERS + ")";
// The same list for what was typed: a search for "juha" or "pivo" ranks those normally.
const FLAVOUR_CARRIER_WORD = new RegExp("^(" + CARRIERS.replace(/\\M/g, "$").replace("|zam\\.", "") + ")");
// Fresh fish is named by its kind ("Oslić file", "Srdela svježa"), rarely "riba": a search for
// riba also finds these (checked on all names of 3 Dec 2026; "tune" left out: JBL Tune headphones).
export const FISH_KINDS = String.raw`\m(oslic|srdel|skus[aeiu]|losos|pastrv|orad[aeiu]|brancin|tun[au]\M|tunom\M|bakalar|incun|girice|sardin|haring|saran\M|sarana|pangasius|aljask|smud[aeiu]?\M|zubatac|lubin|skarpin|trlj[aeiu]\M|riblj[aeiu] stapic)`;
// Other foods shops name differently from what people type (checked on all names of 3 Dec 2026):
// walnuts are "orah" (one) while people search "orasi"; fresh chicken is "pileći file", "pile".
const OTHER_NAMES: [RegExp, string][] = [
  [/^rib(a|e|i|u|om)?$/, FISH_KINDS],
  [/^ora(h|ha|si|se|sima)$/, String.raw`\m(orah(a|e|om)?|orasi)\M`],
  [/^piletin(a|e|u|om)?$/, String.raw`\mpile(ci|ca|ce|ceg|cih|cim|cu|tin[a-z]*)?\M|\mpil\.|\mpilet\.`],
];
const otherNames = (words: string[]) =>
  words.length === 1 ? OTHER_NAMES.find(([re]) => re.test(words[0]))?.[1] ?? null : null;

export async function search(sql: Sql, words: string[], chains: string[] | null, limit: number, place: Place | null) {
  const results = await searchExactly(sql, words, chains, limit, place);
  if (results.length || (words.length === 1 && /\d{5}/.test(words[0]))) return { results };
  const fixed = await correct(sql, words);
  return fixed ? { results: await searchExactly(sql, fixed, chains, limit, place), corrected: fixed.join(" ") } : { results };
}

/** Nothing found: the nearest words that products are named by ("pini mini" -> "fini mini"), or
 *  the same search without the word that no product has. Null when nothing helps. */
async function correct(sql: Sql, words: string[]): Promise<string[] | null> {
  const typed = words.slice(0, 4);
  const near = await sql`
    SELECT w.i::int AS i, c.word, c.d::int AS d
    FROM jsonb_array_elements_text(${JSON.stringify(typed)}::text::jsonb) WITH ORDINALITY AS w(word, i)
    CROSS JOIN LATERAL (
      SELECT s.word, s.n, levenshtein(s.word, w.word) AS d FROM search_words s
      WHERE length(w.word) BETWEEN 3 AND 20 AND length(s.word) BETWEEN length(w.word) - 2 AND length(w.word) + 2
        AND levenshtein_less_equal(s.word, w.word, CASE WHEN length(w.word) <= 5 THEN 1 ELSE 2 END) <= CASE WHEN length(w.word) <= 5 THEN 1 ELSE 2 END
      ORDER BY d, s.n DESC LIMIT 6
    ) c`;
  // Every way of replacing words, fewest changed letters first.
  let ways: { words: string[]; cost: number }[] = [{ words: [], cost: 0 }];
  typed.forEach((w, k) => {
    const options = [{ word: w, d: 0 }, ...near.filter((r: any) => r.i === k + 1 && r.d > 0).map((r: any) => ({ word: r.word as string, d: r.d as number }))];
    ways = ways.flatMap((s) => options.filter((o) => !s.words.includes(o.word) && (o.word === w || !typed.includes(o.word)))
      .map((o) => ({ words: [...s.words, o.word], cost: s.cost + o.d })));
  });
  // Without one of the words: after every correction.
  if (typed.length > 1)
    ways.push(...typed.map((_, k) => ({ words: typed.filter((_, j) => j !== k), cost: 10 })),
              ...ways.filter((w) => w.cost > 0 && w.cost <= 2).flatMap((w) => typed.map((_, k) => ({ words: w.words.filter((_, j) => j !== k), cost: 12 + w.cost }))));
  const tries = ways.filter((w) => w.cost > 0 && w.words.join("").length >= 3).sort((a, b) => a.cost - b.cost).slice(0, 60);
  if (!tries.length) return null;
  const counts = await sql`${sql`UNION ALL`.join(tries.map((t, k) => sql`
    (SELECT ${k}::int AS k, count(*)::int AS n FROM (SELECT 1 FROM chain_items ci
     WHERE ${sql`AND`.join(t.words.map((w) => sql`ci.search_name LIKE ${"%" + likeEscape(stem(w)) + "%"}`))} LIMIT 200) x)`))}`;
  const best = counts.filter((r: any) => r.n > 0)
    .map((r: any) => ({ ...tries[r.k], n: r.n as number }))
    .sort((a: any, b: any) => a.cost - b.cost || b.n - a.n)[0];
  return best ? best.words : null;
}

async function searchExactly(sql: Sql, words: string[], chains: string[] | null, limit: number, place: Place | null) {
  const full = words.join(" ");
  const stems = words.map(stem);
  const other = otherNames(words);
  // A word may also be the brand, which many chains leave out of the name ("Mlijeko 1 l", brand
  // "Dukat"). Same expression as the index chain_items_brand_gix in schema.sql.
  const brand = sql`translate(lower(ci.brand), 'čćšžđ', 'ccszd')`;
  const byWords = sql`AND`.join(
    stems.map((w) => sql`(ci.search_name LIKE ${"%" + likeEscape(w) + "%"} OR ${brand} ~ ${String.raw`\m` + reEscape(w)})`),
  );
  // A barcode typed or scanned: the product with that code, padded with zeros or not.
  const code = words.length === 1 && /^\d{8,14}$/.test(words[0]) ? words[0].replace(/^0+(?=\d{8})/, "") : null;
  const conds = code
    ? sql`ci.ean IN (${words[0]}, ${code}, ${code.padStart(13, "0")})`
    : other ? sql`(${byWords} OR ci.search_name ~ ${other})` : byWords;
  // Level of a match: 0 every word is a whole word (with Croatian endings) and the first is not
  // just "za/od/s/u... <word>"; 1 otherwise (inside another word, or after such a small word);
  // non-food is always last. Within a level, more chains and a closer name rank higher.
  const whole = sql`AND`.join(words.map((w) => sql`(ci.search_name ~ ${wholeWord(w)} OR ${brand} ~ ${wholeWord(w)})`));
  // Without its last vowel, so "za ribu" counts for "riba" and "za jaje" for "jaja".
  const afterSmallRe = AFTER_SMALL_WORD + reEscape(stems[0].replace(/[aeiou]$/, ""));
  const afterSmall = sql`ci.search_name ~ ${afterSmallRe}`;
  const startsSql = other
    ? sql`(ci.search_name LIKE ${likeEscape(stems[0]) + "%"} OR ci.search_name ~ ${"^(" + other + ")"})`
    : sql`ci.search_name LIKE ${likeEscape(stems[0]) + "%"}`;
  // Another name counts like the word itself, except after "od/s/u..." ("salata od tune").
  const otherGood = other
    ? sql`OR (ci.search_name ~ ${other} AND NOT ci.search_name ~ ${AFTER_SMALL_WORD + "(" + other + ")"})`
    : sql``;
  // Checked over all chains' names of a product: one may say "M&M's bomboni kikiriki", another not;
  // likewise one may say "BBQ umak s medom" where another just says "BBQ umak med" ("minor").
  const askedForSnack = words.some((w) => FLAVOUR_CARRIER_WORD.test(w));
  const flavour = askedForSnack ? sql`false` : sql`ci.search_name ~ ${FLAVOUR_CARRIERS}`;
  const flavourAny = askedForSnack ? sql`false` : sql`search_name ~ ${FLAVOUR_CARRIERS}`;
  const inChains = chains
    ? sql`AND ci.chain_code = ANY(string_to_array(${chains.join(",")}, ','))`
    : sql``;
  // Price range: in nearby stores when a place is given, else over all stores' price lists.
  const priceCtes = place
    ? sql`${nearCte(sql, place, chains)}, ${pricedCtes(sql)},
      prices AS (
        SELECT c.k, coalesce(pr.special_price, pr.price) AS eff
        FROM cand c JOIN priced pr ON pr.item_id = c.item_id WHERE pr.available
      )`
    : sql`prices AS (
        SELECT c.k, coalesce(g.special_price, g.price) AS eff
        FROM cand c JOIN group_prices g ON g.item_id = c.item_id
        WHERE EXISTS (SELECT 1 FROM stores s WHERE s.price_group_id = g.group_id)
        UNION ALL
        SELECT c.k, coalesce(e.special_price, e.price)
        FROM cand c JOIN price_variants e ON e.item_id = c.item_id
      )`;
  // A name that is the word and nothing more ("KRUMPIR RINF. KG", "Mlijeko 1 l"): it tells which
  // category the word belongs to.
  const bare = "^" + words.map((w) => reEscape(stem(w)) + "[a-z]{0,2}").join(" ") +
    String.raw`([ .,/%0-9]|\m(kg|g|l|ml|kom|rinf|rinfuza|rfz|rfs|svjezi|svjeza|svjeze|razred|kl|i|ii)\M)*$`;
  const rows = await sql`
    -- A common word is in tens of thousands of names: the slow tests below run only on the names of
    -- the products that most chains sell (food first, then names that start with the word, short ones).
    WITH common AS MATERIALIZED (
      SELECT ci.*, op.chains_n, op.cat
      FROM chain_items ci LEFT JOIN products op ON op.id = ci.product_id
      WHERE ${conds} ${inChains}
      ORDER BY coalesce(op.cat >= ${FIRST_NON_FOOD}, false), coalesce(op.chains_n, 1) + CASE WHEN ${startsSql} THEN 1 ELSE 0 END DESC,
               length(ci.search_name), ci.id
      LIMIT 3000
    ),
    -- "krumpir" is a vegetable first and frozen fries second, however many chains sell the fries.
    home AS MATERIALIZED (
      SELECT cat FROM common WHERE cat < ${FIRST_NON_FOOD} AND search_name ~ ${bare}
      GROUP BY cat HAVING count(DISTINCT chain_code) > 1
      ORDER BY count(DISTINCT chain_code) DESC, count(*) DESC, cat LIMIT 1
    ),
    hits AS (
      SELECT ci.id, coalesce(ci.cat = (SELECT cat FROM home), false) AS home, ci.product_id, ci.name, ci.brand, ci.quantity, ci.unit, coalesce(ci.chains_n, 1) AS chains_n,
             ${startsSql} AS starts,
             similarity(ci.search_name, ${full}) AS sim,
             coalesce(ci.cat >= ${FIRST_NON_FOOD}, coalesce(ci.category = ANY(${NON_FOOD_CATEGORIES}::text[]), false)
              OR ci.search_name ~ ${NON_FOOD_WORDS}) AS nonfood,
             coalesce((${whole} AND (ci.search_name LIKE ${likeEscape(stems[0]) + "%"} OR NOT ${afterSmall})) ${otherGood}, false) AS good,
             ${flavour} AS flavour,
             (NOT ${startsSql} AND ${afterSmall}) AS minor
      FROM common ci
    ),
    -- k > 0: products.id; k < 0: a chain item not matched to a product yet (-chain_items.id)
    grouped AS (
      SELECT coalesce(product_id, -id) AS k, bool_or(good) AND NOT bool_or(flavour) AND NOT bool_or(minor) AS good,
             bool_or(starts) AS starts, max(sim) AS sim, bool_or(nonfood) AS nonfood, bool_or(home) AS home,
             (array_agg(name ORDER BY starts DESC, sim DESC, id))[1] AS hit_name,
             (array_agg(brand ORDER BY id))[1] AS hit_brand,
             (array_agg(quantity ORDER BY id))[1] AS hit_quantity,
             (array_agg(unit ORDER BY id))[1] AS hit_unit
      FROM hits GROUP BY 1
      ORDER BY bool_or(nonfood), 2 DESC, bool_or(home) DESC, max(sim) + 0.25 * max(chains_n) + CASE WHEN bool_or(starts) THEN 0.15 ELSE 0 END DESC, 1
      LIMIT ${limit + 150}
    ),
    -- Everyday products first: each extra chain selling the product adds 0.25, so milk sold by
    -- all four chains comes before a one-chain "MLIJEKO 0,1" whose name merely matches better.
    -- A product is non-food when any chain's name or category for it says so: one chain may
    -- call a body lotion just "MLIJEKO LACTOUREA 400ml" while another says "mlijeko za tijelo".
    keys AS (
      SELECT g.k, g.starts, g.home, g.sim, g.hit_name, g.hit_brand, g.hit_quantity, g.hit_unit,
             CASE WHEN coalesce(pw.cat >= ${FIRST_NON_FOOD}, g.nonfood OR coalesce(nc.nonfood, false)) THEN 2 WHEN g.good AND NOT coalesce(nc.flavour, false) AND NOT coalesce(nc.minor, false) THEN 0 ELSE 1 END AS level,
             g.sim + CASE WHEN g.starts THEN 0.15 ELSE 0 END + 0.25 * (coalesce(nc.n, 1) - 1)
               -- Fresh food sold by weight and named by the word ("Jabuka crvena", "Krumpir mladi"):
               -- each chain sells its own, so without this, apple juice sold by all four wins.
               + CASE WHEN g.starts AND g.good AND coalesce(pw.w, false) THEN 0.75 ELSE 0 END
               -- Konzum's large restaurant packs ("... GASTRO") after the usual shop sizes.
               - CASE WHEN g.hit_name ILIKE '%gastro%' THEN 0.8 ELSE 0 END AS score
      FROM grouped g
      LEFT JOIN LATERAL (SELECT sold_by_weight AS w, cat FROM products WHERE id = g.k) pw ON true
      LEFT JOIN LATERAL (
        SELECT count(DISTINCT chain_code) AS n,
               bool_or(coalesce(category = ANY(${NON_FOOD_CATEGORIES}::text[]), false)
                       OR search_name ~ ${NON_FOOD_WORDS}) AS nonfood,
               bool_or(${flavourAny}) AS flavour,
               -- any chain's name says "s alpskim mlijekom": an ingredient, even if that name
               -- was not among the hits
               bool_or(search_name ~ ${afterSmallRe} AND search_name NOT LIKE ${likeEscape(stems[0]) + "%"}) AS minor
        FROM chain_items WHERE product_id = g.k AND g.k > 0
      ) nc ON true
      ORDER BY level, g.home DESC, score DESC, g.k
      LIMIT ${limit}
    ),
    -- The same thing in other pack sizes stands right after the best placed one.
    ranked AS (
      SELECT k.k, row_number() OVER (ORDER BY k.level, k.home DESC, k.score DESC, k.k) AS place, p.family_id
      FROM keys k LEFT JOIN products p ON p.id = k.k
    ),
    shown AS (
      SELECT r.k, min(r.place) OVER (PARTITION BY coalesce(r.family_id, -r.place)) AS place, r.place AS own FROM ranked r
      UNION ALL
      SELECT p.id, f.place, 1000 + p.id
      FROM (SELECT family_id, min(place) AS place FROM ranked WHERE family_id IS NOT NULL GROUP BY 1) f
      JOIN products p ON p.family_id = f.family_id
      WHERE NOT EXISTS (SELECT 1 FROM ranked r WHERE r.k = p.id)
    ),
    cand AS (
      SELECT k.k, ci.id AS item_id, ci.chain_code
      FROM shown k JOIN chain_items ci ON ci.product_id = k.k
      WHERE k.k > 0 ${inChains}
      UNION ALL
      SELECT k.k, ci.id, ci.chain_code
      FROM shown k JOIN chain_items ci ON ci.id = -k.k
      WHERE k.k < 0
    ),
    ${priceCtes},
    price_range AS (
      SELECT k, min(eff)::float8 AS min_price, max(eff)::float8 AS max_price FROM prices GROUP BY k
    ),
    key_chains AS (
      SELECT k, to_jsonb(array_agg(DISTINCT chain_code ORDER BY chain_code)) AS chains FROM cand GROUP BY k
    )
    SELECT k.k, k.hit_name, k.hit_brand, k.hit_quantity, k.hit_unit, kc.chains,
           pr.min_price, pr.max_price, ${productSelect(sql)}
    FROM shown s
    LEFT JOIN keys k0 ON k0.k = s.k
    CROSS JOIN LATERAL (SELECT s.k, k0.hit_name, k0.hit_brand, k0.hit_quantity, k0.hit_unit) k
    JOIN key_chains kc ON kc.k = k.k
    LEFT JOIN price_range pr ON pr.k = k.k
    LEFT JOIN products p ON p.id = k.k
    ${productJoins(sql)}
    ORDER BY s.place, s.own, k.k
    LIMIT ${limit}`;
  return rows.map((r: any) => {
      const base =
        r.k > 0
          ? productOut(r)
          : {
              key: `item:${-r.k}`,
              ean: null,
              name: tidyName(r.hit_name, r.hit_brand),
              brand: tidyBrand(r.hit_brand),
              ...parseSize(r.hit_quantity, r.hit_unit),
              image_url: null,
              thumb_url: null,
              image_credit: null,
              image_source_page: null,
              similar_group: null,
              similar_group_label: null,
              per_kg: false,
              unit_price_per: null,
              family: null,
              pack_count: null,
              category: null,
            };
    return { ...base, chains: r.chains, min_price: r.min_price, max_price: r.max_price };
  });
}

// ---------------------------------------------------------------- stores near

export async function storesNear(sql: Sql, p: Place, chains: string[] | null = p.chains): Promise<StoreOut[]> {
  const rows = await sql`
    WITH ${nearCte(sql, p, chains)}
    SELECT n.*, c.name AS chain_name
    FROM near n JOIN chains c ON c.code = n.chain_code
    -- A store known only by its town has no real distance: after the others.
    ORDER BY (n.location_precision = 'town'), n.distance_km, n.id`;
  return rows.map(storeOut);
}

// ---------------------------------------------------------------- places

export async function places(sql: Sql, q: string) {
  const esc = likeEscape(q);
  const rows = await sql`
    WITH towns AS (
      SELECT translate(lower(s.city), 'čćšžđ', 'ccszd') AS f,
             mode() WITHIN GROUP (ORDER BY s.city) AS name,
             mode() WITHIN GROUP (ORDER BY s.zipcode) AS zipcode,
             avg(ST_Y(s.location::geometry))::float8 AS lat,
             avg(ST_X(s.location::geometry))::float8 AS lon,
             count(*)::int AS stores,
             bool_or(s.zipcode LIKE ${esc + "%"}) AS zip_match
      FROM stores s
      WHERE s.location IS NOT NULL AND coalesce(s.city, '') <> ''
        AND coalesce(s.geocode_level, 'address') IN ('address', 'street', 'town')
      GROUP BY 1
    )
    SELECT * FROM towns
    WHERE f LIKE ${"%" + esc + "%"} OR zip_match
    ORDER BY (f LIKE ${esc + "%"}) DESC, stores DESC, f
    LIMIT 10`;
  return {
    places: rows.map((r: any) => ({
      name: tidyPlace(r.name),
      zipcode: r.zipcode || null,
      lat: Math.round(r.lat * 1e5) / 1e5,
      lon: Math.round(r.lon * 1e5) / 1e5,
      stores: r.stores,
    })),
  };
}

// ---------------------------------------------------------------- one product

/** CTE cand: chain items of one product, with its size (for unit prices). */
function productCand(sql: Sql, pid: number) {
  return sql`cand AS (
    SELECT ci.id AS item_id, ci.chain_code, p.id AS product_id, p.sold_by_weight, p.size_amount, p.size_unit
    FROM chain_items ci JOIN products p ON p.id = ci.product_id
    WHERE ci.product_id = ${pid}::int
  )`;
}

export async function productPrices(sql: Sql, pid: number, p: Place) {
  const rows = await sql`
    WITH ${productCand(sql, pid)}, ${nearCte(sql, p)}, ${pricedCtes(sql)}
    SELECT n.*, ch.name AS chain_name, pr.price, pr.special_price, pr.unit_price, pr.anchor_price, pr.best_price_30,
           pr.sale_type, pr.available, c.sold_by_weight, c.size_unit
    FROM priced pr
    JOIN cand c ON c.item_id = pr.item_id
    JOIN near n ON n.id = pr.store_id
    JOIN chains ch ON ch.code = n.chain_code`;
  const prices = rows.map((r: any) => ({
    store: storeOut(r),
    price: r.price,
    special_price: r.special_price,
    effective_price: r.special_price ?? r.price,
    unit_price: r.unit_price,
    anchor_price: r.anchor_price,
    best_price_30: r.best_price_30,
    sale_type: r.sale_type || null,
    unit_price_per: unitPricePer(r.sold_by_weight, r.size_unit),
    available: r.available,
    price_date: r.price_date,
  }));
  // A store could list two items of the same product: keep its cheapest available one.
  const best = new Map<number, (typeof prices)[number]>();
  for (const x of prices) {
    const old = best.get(x.store.id);
    if (!old || (x.available && !old.available) || (x.available === old.available && x.effective_price < old.effective_price))
      best.set(x.store.id, x);
  }
  return [...best.values()].sort(
    (a, b) =>
      Number(b.available) - Number(a.available) ||
      a.effective_price - b.effective_price ||
      Number(a.store.location_precision === "town") - Number(b.store.location_precision === "town") ||
      a.store.distance_km - b.store.distance_km ||
      a.store.id - b.store.id,
  );
}

/** Chains that sell the product, but in no shop of the comparison, with their prices anywhere. */
export async function elsewhere(sql: Sql, pid: number, near: string[]) {
  const rows = await sql`
    SELECT ci.chain_code AS chain, ch.name AS chain_name,
           min(coalesce(g.special_price, g.price))::float8 AS min_price, max(coalesce(g.special_price, g.price))::float8 AS max_price
    FROM chain_items ci JOIN chains ch ON ch.code = ci.chain_code
    JOIN group_prices g ON g.item_id = ci.id
    WHERE ci.product_id = ${pid}::int AND coalesce(g.special_price, g.price) > 0
      AND NOT ci.chain_code = ANY(string_to_array(${near.join(",")}, ','))
      AND EXISTS (SELECT 1 FROM stores s WHERE s.price_group_id = g.group_id)
    GROUP BY 1, 2 ORDER BY 3, 2`;
  return rows.map((r: any) => ({ chain: r.chain, chain_name: r.chain_name, min_price: r.min_price, max_price: r.max_price }));
}

/** How far to look for a chain's closest shop. */
const NEAREST_MAX_KM = 150;

/** The closest shops of one chain that have the product, with its price there. A shop known only
 *  by its town may be anywhere in it, so it counts as 5 km farther. */
export async function nearest(sql: Sql, pid: number, chain: string, p: Place, limit: number) {
  const rows = await sql`
    WITH ${productCand(sql, pid)},
    pt AS MATERIALIZED (SELECT ST_SetSRID(ST_MakePoint(${p.lon}::float8, ${p.lat}::float8), 4326)::geography AS g),
    near AS MATERIALIZED (
      SELECT s.id, s.chain_code, s.price_group_id, s.type, s.address, s.city,
             ST_Y(s.location::geometry)::float8 AS lat, ST_X(s.location::geometry)::float8 AS lon,
             (ST_Distance(s.location, pt.g) / 1000.0)::float8 AS distance_km,
             coalesce(s.geocode_level, 'address') AS location_precision, s.last_seen::text AS price_date,
             CASE WHEN s.hours_seen > current_date - 60 THEN s.hours END AS hours
      FROM stores s, pt
      WHERE s.chain_code = ${chain} AND s.location IS NOT NULL
        AND coalesce(s.geocode_level, 'address') IN ('address', 'street', 'town')
        AND ST_DWithin(s.location, pt.g, ${NEAREST_MAX_KM * 1000}::float8)
        AND EXISTS (SELECT 1 FROM cand c JOIN chain_items ci ON ci.id = c.item_id
                    WHERE c.chain_code = s.chain_code AND on_list(s.listed, ci.pos)
                      AND NOT coalesce(on_list(s.sold_out, ci.pos), false))
      ORDER BY ST_Distance(s.location, pt.g) + CASE WHEN s.geocode_level = 'town' THEN 5000 ELSE 0 END, s.id
      LIMIT ${limit}
    ), ${pricedCtes(sql)}
    SELECT DISTINCT ON (n.distance_km + CASE WHEN n.location_precision = 'town' THEN 5 ELSE 0 END, n.id)
           n.*, ch.name AS chain_name, pr.price, pr.special_price, pr.available
    FROM priced pr JOIN near n ON n.id = pr.store_id JOIN chains ch ON ch.code = n.chain_code
    WHERE pr.available
    ORDER BY n.distance_km + CASE WHEN n.location_precision = 'town' THEN 5 ELSE 0 END, n.id, coalesce(pr.special_price, pr.price)`;
  return rows.map((r: any) => ({
    store: storeOut(r),
    price: r.price,
    special_price: r.special_price,
    effective_price: r.special_price ?? r.price,
  }));
}

/** Each product at its best nearby: price, the nearest shop with that price, chains that have it.
 *  In the order given; products no nearby shop has come back with store null and, if asked, the
 *  lowest price anywhere. */
export async function atBest(sql: Sql, pids: number[], p: Place) {
  if (!pids.length) return [];
  const rows = await sql`
    WITH want AS (
      SELECT v::int AS pid, i FROM unnest(string_to_array(${pids.join(",")}, ',')) WITH ORDINALITY AS u(v, i)
    ),
    cand AS (
      SELECT ci.id AS item_id, ci.chain_code, pp.id AS product_id, pp.sold_by_weight, pp.size_amount, pp.size_unit
      FROM want w JOIN products pp ON pp.id = w.pid JOIN chain_items ci ON ci.product_id = pp.id
    ),
    ${nearCte(sql, p)}, ${pricedCtes(sql)},
    per_store AS (
      SELECT c.product_id, c.chain_code, pr.store_id, pr.distance_km, pr.location_precision, pr.price, pr.special_price, pr.best_price_30,
             coalesce(pr.special_price, pr.price)::float8 AS eff, ${perUnit(sql)} AS per_unit
      FROM cand c JOIN priced pr ON pr.item_id = c.item_id WHERE pr.available
    ),
    best AS (
      SELECT DISTINCT ON (x.product_id) x.*
      FROM per_store x
      ORDER BY x.product_id, x.eff, (x.location_precision = 'town'), x.distance_km, x.store_id
    ),
    spread AS (
      SELECT product_id, max(eff)::float8 AS max_price, count(DISTINCT store_id)::int AS stores,
             to_jsonb(array_agg(DISTINCT chain_code ORDER BY chain_code)) AS chains
      FROM per_store GROUP BY 1
    ),
    away AS (
      SELECT c.product_id, min(coalesce(g.special_price, g.price))::float8 AS low
      FROM cand c JOIN group_prices g ON g.item_id = c.item_id
      WHERE NOT EXISTS (SELECT 1 FROM best b WHERE b.product_id = c.product_id)
        AND EXISTS (SELECT 1 FROM stores s WHERE s.price_group_id = g.group_id)
      GROUP BY 1
    )
    SELECT b.price, b.special_price, b.best_price_30, b.eff, b.per_unit, sp.max_price, sp.stores, sp.chains, aw.low AS away_low,
           n.*, ch.name AS chain_name, ${productSelect(sql)}
    FROM want w
    JOIN products p ON p.id = w.pid
    LEFT JOIN best b ON b.product_id = p.id
    LEFT JOIN spread sp ON sp.product_id = p.id
    LEFT JOIN away aw ON aw.product_id = p.id
    LEFT JOIN near n ON n.id = b.store_id
    LEFT JOIN chains ch ON ch.code = n.chain_code
    ${productJoins(sql)}
    ORDER BY w.i`;
  return rows.map((r: any) => {
    const special = r.eff !== null && r.special_price !== null && r.special_price < r.price;
    return {
      ...productOut(r),
      min_price: r.eff ?? null,
      max_price: r.max_price ?? null,
      regular_price: special ? r.price : null,
      on_special: r.special_price !== null && r.special_price !== undefined,
      weak: r.special_price !== null && r.best_price_30 !== null && r.best_price_30 < r.special_price - 0.005,
      unit_price: r.eff !== null && r.per_unit !== null ? round2(r.per_unit) : null,
      piece_price: r.eff !== null && r.p_pack_count ? round2(r.eff / r.p_pack_count) : null,
      stores: r.stores ?? 0,
      chains: r.chains ?? [],
      store: r.eff !== null ? storeOut(r) : null,
      price_elsewhere: r.away_low ?? null,
    };
  });
}

/** The same product in other pack sizes, smallest first. */
export async function packs(sql: Sql, pid: number, p: Place) {
  const ids = await sql`
    SELECT o.id FROM products me JOIN products o ON o.family_id = me.family_id AND o.id <> me.id
    WHERE me.id = ${pid}::int ORDER BY o.size_amount, o.id LIMIT 10`;
  return atBest(sql, ids.map((r: any) => r.id), p);
}

// ---------------------------------------------------------------- categories

export async function categories(sql: Sql) {
  const rows = await sql`SELECT id, department, code, name, products FROM categories WHERE products > 0 ORDER BY id`;
  const departments: { name: string; categories: { code: string; name: string; products: number }[] }[] = [];
  for (const r of rows as any[]) {
    let d = departments.find((x) => x.name === r.department);
    if (!d) departments.push((d = { name: r.department, categories: [] }));
    d.categories.push({ code: r.code, name: r.name, products: r.products });
  }
  return { departments };
}

export type BrowseSort = "popular" | "price" | "unit" | "discount";

/** Products looked at in one category: those the most chains sell. */
const BROWSE_POOL = 1500;

/**
 * A category's products that nearby shops sell, a page at a time. The order comes from the price
 * lists nearby shops share; then the page's products are priced shop by shop like everywhere else.
 */
export async function browse(sql: Sql, code: string, p: Place, sort: BrowseSort, offset: number, limit: number) {
  const order =
    sort === "price" ? sql`eff, chains_n DESC`
    : sort === "unit" ? sql`per_unit NULLS LAST, chains_n DESC`
    : sort === "discount" ? sql`off DESC, chains_n DESC`
    : sql`chains_n DESC`;
  const rows = await sql`
    WITH ${nearCte(sql, p)},
    pool AS MATERIALIZED (
      SELECT p.id, p.chains_n, p.sold_by_weight, p.size_amount, p.size_unit
      FROM products p WHERE p.cat = (SELECT id FROM categories WHERE code = ${code})
      ORDER BY p.chains_n DESC, p.id LIMIT ${BROWSE_POOL}
    ),
    ${nearLists(sql, sql`true`)},
    -- What some nearby shop has on its shelf. The LATERAL ... OFFSET 0 parts keep PostgreSQL to these
    -- products: it expects one shop nearby whatever the radius, and would read whole price lists.
    things AS MATERIALIZED (
      SELECT c.*, ci.id AS item_id, ci.chain_code
      FROM pool c CROSS JOIN LATERAL (SELECT i.id, i.chain_code, i.pos FROM chain_items i WHERE i.product_id = c.id OFFSET 0) ci
      WHERE EXISTS (SELECT 1 FROM near_lists l WHERE l.chain_code = ci.chain_code AND on_list(l.listed, ci.pos)
                      AND NOT coalesce(on_list(l.sold_out, ci.pos), false))
    ),
    lists AS MATERIALIZED (SELECT chain_code, array_agg(DISTINCT price_group_id) AS ids FROM near GROUP BY 1),
    ${sort === "popular" ? sql`offer AS (SELECT DISTINCT id, chains_n FROM things)` : sql`offer AS (
      SELECT c.id, c.chains_n, min(coalesce(g.special_price, g.price)) AS eff,
             min(CASE WHEN c.sold_by_weight THEN coalesce(g.special_price, g.price)
                      WHEN c.size_amount > 0 THEN coalesce(g.special_price, g.price)
                           * CASE WHEN c.size_unit IN ('g', 'ml') THEN 1000 ELSE 1 END / c.size_amount END) AS per_unit,
             max(CASE WHEN g.special_price < g.price AND g.special_price > 0.2 * g.price THEN 1 - g.special_price / g.price ELSE 0 END) AS off
      FROM things c
      JOIN lists l ON l.chain_code = c.chain_code
      CROSS JOIN LATERAL (
        SELECT gp.price, gp.special_price FROM group_prices gp
        WHERE gp.item_id = c.item_id AND gp.group_id = ANY(l.ids) OFFSET 0
      ) g
      GROUP BY 1, 2
      ${sort === "discount" ? sql`HAVING max(CASE WHEN g.special_price < g.price AND g.special_price > 0.2 * g.price THEN 1 ELSE 0 END) = 1` : sql``}
    )`}
    SELECT id, count(*) OVER ()::int AS total FROM offer ORDER BY ${order}, id OFFSET ${offset} LIMIT ${limit}`;
  const products = await atBest(sql, rows.map((r: any) => r.id), p);
  return { total: rows[0]?.total ?? 0, next: rows.length === limit ? offset + limit : null, products: products.filter((x) => x.store) };
}

/** Similar products cheaper per kg/l/piece than this share of the group's typical (median)
 *  nearby unit price are treated as data errors and not offered. */
const PLAUSIBLE_SHARE = 0.4;

/** CTE plausible: rows of `src` (product_id, per_unit, ...) without implausibly cheap unit prices. */
function typicalFilter(sql: Sql, src: string) {
  return sql`
    med AS (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY per_unit) AS m FROM ${sql(src)}),
    plausible AS (SELECT x.* FROM ${sql(src)} x, med WHERE x.per_unit >= ${PLAUSIBLE_SHARE} * med.m)`;
}

/** CTEs for a basket: req (its rows), opts (what each shop has for each row) and typical (usual price per unit). */
function basketOptions(sql: Sql, wanted: object[], p: Place) {
  return sql`
      req AS (
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(wanted)}::text::jsonb) AS r(k int, pid int, gid int, qty float8)
      ),
      cand AS (
        SELECT r.k, r.pid AS req_pid, false AS is_similar, ci.id AS item_id, ci.chain_code, ci.quantity, ci.unit,
               pp.id AS product_id, pp.name, pp.brand, pp.sold_by_weight, pp.size_amount, pp.size_unit
        FROM req r JOIN products pp ON pp.id = r.pid JOIN chain_items ci ON ci.product_id = pp.id
        WHERE r.gid IS NULL
        UNION ALL
        SELECT r.k, r.pid, true, ci.id, ci.chain_code, ci.quantity, ci.unit,
               pp.id, pp.name, pp.brand, pp.sold_by_weight, pp.size_amount, pp.size_unit
        FROM req r JOIN products pp ON pp.similar_group_id = r.gid JOIN chain_items ci ON ci.product_id = pp.id
        WHERE r.gid IS NOT NULL
      ),
      ${nearCte(sql, p)}, ${pricedCtes(sql)},
      opts AS (
        SELECT c.k, c.is_similar, c.req_pid, pr.store_id, c.product_id, c.name, c.brand, c.quantity, c.unit,
               c.sold_by_weight, c.size_amount::float8 AS size_amount, c.size_unit,
               coalesce(pr.special_price, pr.price)::float8 AS eff, ${perUnit(sql)} AS per_unit
        FROM cand c JOIN priced pr ON pr.item_id = c.item_id
        WHERE pr.available
      ),
      typical AS (
        SELECT k, percentile_cont(0.5) WITHIN GROUP (ORDER BY per_unit) AS med
        FROM opts WHERE is_similar GROUP BY k
      )`;
}

/** What each row of a basket may use: its product (exact), or every product of its group (similar). */
function wantedRows(resolved: { pid: number | null; gid: number | null }[], items: BasketItem[]) {
  return resolved
    .map((r, k) => ({ k, pid: r.pid, gid: items[k].match === "similar" ? r.gid : null, qty: items[k].qty }))
    .filter((r) => r.pid !== null || r.gid !== null);
}

/** Up to 6 other products of the same similar group sold nearby, cheapest per kg/l/piece first,
 *  each with its cheapest nearby store. */
export async function similarNearby(sql: Sql, pid: number, gid: number, p: Place) {
  const rows = await sql`
    WITH cand AS (
      SELECT ci.id AS item_id, ci.chain_code, pp.id AS product_id, pp.sold_by_weight, pp.size_amount, pp.size_unit
      FROM products pp JOIN chain_items ci ON ci.product_id = pp.id
      WHERE pp.similar_group_id = ${gid}::int AND pp.id <> ${pid}::int
    ),
    ${nearCte(sql, p)}, ${pricedCtes(sql)},
    per_store AS (
      SELECT c.product_id, pr.store_id,
             coalesce(pr.special_price, pr.price)::float8 AS eff, ${perUnit(sql)} AS per_unit
      FROM cand c JOIN priced pr ON pr.item_id = c.item_id
      WHERE pr.available
    ),
    ${typicalFilter(sql, "per_store")},
    best AS (
      SELECT DISTINCT ON (product_id) product_id, store_id, eff, per_unit,
             count(*) OVER (PARTITION BY product_id)::int AS stores
      FROM plausible
      ORDER BY product_id, per_unit, eff, store_id
    ),
    top AS (SELECT * FROM best ORDER BY per_unit, eff, product_id LIMIT 6)
    SELECT t.product_id, t.eff, t.per_unit, t.stores, n.*, ch.name AS chain_name, ${productSelect(sql)}
    FROM top t
    JOIN near n ON n.id = t.store_id
    JOIN chains ch ON ch.code = n.chain_code
    JOIN products p ON p.id = t.product_id
    ${productJoins(sql)}
    ORDER BY t.per_unit, t.eff, t.product_id`;
  return rows.map((r: any) => ({
    ...productOut(r),
    effective_price: r.eff,
    unit_price: round2(r.per_unit),
    stores: r.stores,
    store: storeOut(r),
  }));
}

// ---------------------------------------------------------------- basket

export async function basket(sql: Sql, items: BasketItem[], p: Place, maxStores: number) {
  const [resolved, stores] = await Promise.all([resolve(sql, items.map((i) => i.key)), storesNear(sql, p)]);
  const wanted = wantedRows(resolved, items);
  const rows: any[] = wanted.length
    ? await sql`
      WITH ${basketOptions(sql, wanted, p)}
      SELECT DISTINCT ON (o.k, o.store_id) o.*
      FROM opts o LEFT JOIN typical t ON t.k = o.k
      -- A substitute far below the usual price per kg/l/piece is almost always a price for one
      -- piece listed as a pack (e.g. 0.14 EUR for "10 eggs"): never use it.
      WHERE NOT o.is_similar OR o.product_id = o.req_pid OR o.per_unit >= ${PLAUSIBLE_SHARE} * t.med
      ORDER BY o.k, o.store_id,
               CASE WHEN o.is_similar THEN o.per_unit ELSE 0 END,
               o.product_id IS DISTINCT FROM o.req_pid,
               o.eff,
               o.product_id`
    : [];
  const best = new Map<string, any>();
  for (const r of rows) best.set(`${r.store_id}|${r.k}`, r);

  const out = stores.map((store) => {
    const lines: any[] = [];
    const missing: { key: string; name: string | null }[] = [];
    let cents = 0;
    items.forEach((it, k) => {
      const r = best.get(`${store.id}|${k}`);
      if (!r) {
        missing.push({ key: it.key.key, name: resolved[k].name });
        return;
      }
      const lineCents = Math.round(r.eff * 100 * it.qty);
      cents += lineCents;
      lines.push({
        key: it.key.key,
        qty: it.qty,
        match: it.match,
        ...(it.match === "similar"
          ? {
              used: {
                key: `p:${r.product_id}`,
                name: tidyName(r.name, r.brand),
                ...sizeOut(r.sold_by_weight, r.size_amount, r.size_unit, r.quantity, r.unit),
                substitute: r.product_id !== resolved[k].pid,
              },
            }
          : {}),
        effective_price: r.eff,
        unit_price: round2(r.per_unit),
        unit_price_per: unitPricePer(r.sold_by_weight, r.size_unit),
        line_total: lineCents / 100,
      });
    });
    return { store, total: cents / 100, complete: missing.length === 0, missing, lines };
  });
  // Complete baskets first (cheapest first); then incomplete ones by how many items are
  // missing, then total; then stores with a real distance, nearest first. An incomplete basket is
  // never ranked above a complete one.
  out.sort(
    (a, b) =>
      Number(b.complete) - Number(a.complete) ||
      a.missing.length - b.missing.length ||
      a.total - b.total ||
      // A store known only by its town has no real distance: after stores with one.
      Number(a.store.location_precision === "town") - Number(b.store.location_precision === "town") ||
      a.store.distance_km - b.store.distance_km ||
      a.store.id - b.store.id,
  );
  return { stores: keepEveryChain(out, maxStores), stores_compared: out.length };
}

/** All of Croatia: well over the longest way across it, in km. */
const COUNTRY_KM = 700;

/**
 * The whole basket in every shop of the country: for each chain its best shop (the most products,
 * then the lowest total, then the nearest) and how many of its shops cost the same. Only sums leave
 * the database: line by line this would be hundreds of thousands of rows.
 */
export async function basketCountry(sql: Sql, items: BasketItem[], p: Place) {
  const resolved = await resolve(sql, items.map((i) => i.key));
  const wanted = wantedRows(resolved, items);
  if (!wanted.length) return { items: items.length, stores_compared: 0, stores_complete: 0, chains: [] };
  const rows: any[] = await sql`
    WITH ${basketOptions(sql, wanted, { ...p, radiusKm: COUNTRY_KM, chains: null, stores: null })},
    best AS (
      SELECT DISTINCT ON (o.k, o.store_id) o.k, o.store_id, o.eff
      FROM opts o LEFT JOIN typical t ON t.k = o.k
      WHERE NOT o.is_similar OR o.product_id = o.req_pid OR o.per_unit >= ${PLAUSIBLE_SHARE} * t.med
      ORDER BY o.k, o.store_id, CASE WHEN o.is_similar THEN o.per_unit ELSE 0 END, o.product_id IS DISTINCT FROM o.req_pid, o.eff, o.product_id
    ),
    sums AS (
      SELECT b.store_id, count(*)::int AS found, sum(round((b.eff * r.qty * 100)::numeric))::float8 AS cents
      FROM best b JOIN req r USING (k) GROUP BY 1
    ),
    ranked AS (
      SELECT n.*, s.found, s.cents,
             count(*) OVER (PARTITION BY n.chain_code, s.found, s.cents)::int AS same,
             row_number() OVER (PARTITION BY n.chain_code ORDER BY s.found DESC, s.cents, (n.location_precision = 'town'), n.distance_km, n.id) AS place
      FROM sums s JOIN near n ON n.id = s.store_id
    )
    SELECT r.*, c.name AS chain_name, (SELECT count(*) FROM sums)::int AS compared,
           (SELECT count(*) FROM sums WHERE found = ${items.length})::int AS complete
    FROM ranked r JOIN chains c ON c.code = r.chain_code WHERE r.place = 1
    ORDER BY r.found DESC, r.cents, r.distance_km, r.id`;
  return {
    items: items.length,
    stores_compared: rows[0]?.compared ?? 0,
    stores_complete: rows[0]?.complete ?? 0,
    chains: rows.map((r) => ({ store: storeOut(r), total: r.cents / 100, found: r.found, same_total: r.same })),
  };
}

/** How much a chain's regular prices differ between its own shops, and the products that differ the most. */
export async function chainSpread(sql: Sql, chain: string | null) {
  const chains = await sql`
    SELECT d.chain_code AS chain, c.name AS chain_name, d.shops, d.products, d.differ, d.day::text AS day
    FROM chain_spread d JOIN chains c ON c.code = d.chain_code ORDER BY c.name`;
  const rows: any[] = chain
    ? await sql`
      SELECT p.id, p.name, p.brand, p.size_amount::float8 AS amount, p.size_unit, d.low::float8 AS low, d.high::float8 AS high,
             d.low_shops, d.high_shops, d.shops, a.address AS low_address, a.city AS low_city, b.address AS high_address, b.city AS high_city
      FROM chain_spread_products d JOIN products p ON p.id = d.product_id
      JOIN stores a ON a.id = d.low_store JOIN stores b ON b.id = d.high_store
      WHERE d.chain_code = ${chain} ORDER BY d.high / d.low DESC, p.id`
    : [];
  return {
    chains: chains.map((c: any) => ({ ...c })),
    products: rows.map((r) => ({
      key: `p:${r.id}`,
      name: tidyName(r.name, r.brand),
      brand: tidyBrand(r.brand),
      ...(niceSize(r.amount, r.size_unit) ?? { quantity: null, unit: null }),
      low: { price: r.low, shops: r.low_shops, address: tidyPlace(r.low_address), city: tidyPlace(r.low_city) },
      high: { price: r.high, shops: r.high_shops, address: tidyPlace(r.high_address), city: tidyPlace(r.high_city) },
      shops: r.shops,
    })),
  };
}

/** The first `max` of a ranked list, but with the best store of every chain in it: a chain with
 *  sixty cheap shops must not push the others out of the comparison. The order stays. */
export function keepEveryChain<T extends { store: { chain: string } }>(ranked: T[], max: number): T[] {
  if (ranked.length <= max) return ranked;
  const seen = new Set<string>();
  const first = new Set<number>();
  ranked.forEach((r, i) => {
    if (first.size < max && !seen.has(r.store.chain)) {
      seen.add(r.store.chain);
      first.add(i);
    }
  });
  for (let i = 0; i < ranked.length && first.size < max; i++) first.add(i);
  return ranked.filter((_, i) => first.has(i));
}

// ---------------------------------------------------------------- special offers nearby

/** Special prices looked at: the biggest discounts (one product can be on many price lists). */
const OFFER_ROWS = 20000;

/**
 * Products on special offer in nearby stores, biggest discount first, food before the rest:
 * first what is sold by weight or has a weight or volume (nonfood 0), then products without one
 * (1: toys, decorations, clothes, but also some meals), then what names or categories call non-food (2).
 * The regular price is the one the chain publishes beside the special price. Konzum publishes only
 * the sale price (since 17 Nov 2026), so there it is the last price before the offer, from our
 * own history (at most 90 days back); without one the discount is unknown and the product is left
 * out. "weak" = the product was cheaper than this at some point in the last 30 days.
 * Offers come from the price lists many stores share; each is shown at the nearest store that
 * lists the product at exactly that price. Over 80% off is almost always a unit mix-up: left out.
 */
export async function offers(sql: Sql, place: Place, chains: string[] | null, limit: number, category: string | null = null) {
  const rows = await sql`
    WITH ${nearCte(sql, place, chains)},
    grp AS (SELECT DISTINCT price_group_id AS group_id FROM near WHERE price_group_id IS NOT NULL),
    -- The biggest discounts of all price lists nearby first; the joins and the slow name test only
    -- for those.
    special AS MATERIALIZED (
      SELECT g.group_id, g.item_id, g.special_price, g.best_price_30,
             CASE WHEN g.special_price < g.price THEN g.price ELSE h.price END AS regular
      FROM grp JOIN group_prices g ON g.group_id = grp.group_id
      LEFT JOIN LATERAL (
        SELECT ph.price FROM price_history ph
        WHERE g.special_price >= g.price AND ph.group_id = g.group_id AND ph.item_id = g.item_id
          AND ph.price IS NOT NULL AND ph.special_price IS NULL AND ph.valid_from >= current_date - 90
        ORDER BY ph.valid_from DESC LIMIT 1
      ) h ON true
      WHERE g.special_price > 0
    ),
    listed AS MATERIALIZED (
      SELECT x.*, 1 - x.special_price / x.regular AS off FROM special x
      WHERE x.regular > 0 AND x.special_price / x.regular BETWEEN 0.2 AND 0.95
        ${category ? sql`AND x.item_id IN (SELECT i.id FROM products o JOIN chain_items i ON i.product_id = o.id
                                       WHERE o.cat = (SELECT id FROM categories WHERE code = ${category}))` : sql``}
      ORDER BY off DESC, x.item_id, x.group_id LIMIT ${OFFER_ROWS}
    ),
    best AS (
      SELECT DISTINCT ON (ci.product_id) ci.product_id, l.group_id, l.item_id, ci.pos, l.special_price, l.regular,
             l.best_price_30, l.off, op.cat, op.sold_by_weight, op.size_unit, ci.category, ci.search_name
      FROM listed l JOIN chain_items ci ON ci.id = l.item_id JOIN products op ON op.id = ci.product_id
      ORDER BY ci.product_id, l.off DESC, l.group_id
    ),
    biggest AS MATERIALIZED (
      SELECT * FROM best ORDER BY coalesce(cat >= ${FIRST_NON_FOOD}, false), off DESC, product_id LIMIT ${limit * 2 + 600}
    ),
    top AS (
      SELECT x.*, CASE WHEN cat >= ${FIRST_NON_FOOD} THEN 2
                       WHEN cat IS NOT NULL THEN 0
                       WHEN coalesce(category = ANY(${NON_FOOD_CATEGORIES}::text[]), false)
                         OR search_name ~ ${NON_FOOD_WORDS} THEN 2
                       WHEN category <> '' OR sold_by_weight OR size_unit IN ('g', 'ml') THEN 0
                       ELSE 1 END AS nonfood
      FROM biggest x ORDER BY nonfood, off DESC, product_id LIMIT ${limit * 2}
    ),
    ${nearLists(sql, sql`n.price_group_id IN (SELECT group_id FROM top)`)}
    SELECT n.*, c.name AS chain_name, t.special_price::float8 AS special_price, t.regular::float8 AS regular,
           t.best_price_30::float8 AS best_price_30, t.off::float8 AS off, ${productSelect(sql)}
    FROM top t
    CROSS JOIN LATERAL (
      SELECT n.* FROM near n JOIN near_lists l ON l.id = n.id
      WHERE n.price_group_id = t.group_id AND on_list(l.listed, t.pos)
        AND NOT coalesce(on_list(l.sold_out, t.pos), false)
        AND NOT EXISTS (SELECT 1 FROM price_variants v WHERE v.item_id = t.item_id AND v.store_ids && ARRAY[n.id])
      ORDER BY (n.location_precision = 'town'), n.distance_km, n.id LIMIT 1
    ) n
    JOIN chains c ON c.code = n.chain_code
    JOIN products p ON p.id = t.product_id
    ${productJoins(sql)}
    -- A store known only by its town may be far away: its offers come after the sure ones.
    ORDER BY t.nonfood, (n.location_precision = 'town'), t.off DESC, t.product_id
    LIMIT ${limit}`;
  return {
    offers: rows.map((r: any) => ({
      ...productOut(r),
      regular_price: r.regular,
      special_price: r.special_price,
      percent_off: Math.round(r.off * 100),
      weak: r.best_price_30 !== null && r.best_price_30 < r.special_price - 0.005,
      store: storeOut(r),
    })),
  };
}

// ---------------------------------------------------------------- history

export async function history(sql: Sql, pid: number, days: number) {
  // Group prices come from price_history (one row per change). A group that lost its last store
  // (store_count = 0) ends on the day that happened (price_groups.updated); its last price must
  // not stay in the chart as the lowest for ever.
  // Single stores below or above all groups: price_range_history, one row per change for the
  // whole chain. Before chains.ranges_since they were kept per store in store_exception_history
  // (price NULL = back to the group price, so it is skipped).
  // A day's value per chain = lowest and highest of all these in force that day. Approximate
  // (the UI says "približno"): a group price counts even if every store of that group had its
  // own price that day.
  const rows = await sql`
    WITH items AS (
      SELECT ci.id, ci.chain_code, c.ranges_since
      FROM chain_items ci JOIN chains c ON c.code = ci.chain_code WHERE ci.product_id = ${pid}::int
    ),
    last AS (SELECT max(last_seen) AS d FROM stores WHERE chain_code IN (SELECT chain_code FROM items)),
    days AS (
      SELECT gs::date AS d
      FROM last, generate_series(last.d - ${days - 1}::int, last.d, interval '1 day') gs
    ),
    changes AS (
      SELECT i.chain_code, coalesce(h.special_price, h.price) AS low, coalesce(h.special_price, h.price) AS high,
             h.valid_from,
             coalesce(lead(h.valid_from) OVER (PARTITION BY h.group_id, h.item_id ORDER BY h.valid_from),
                      CASE WHEN g.store_count = 0 THEN g.updated END) AS until
      FROM price_history h JOIN items i ON i.id = h.item_id JOIN price_groups g ON g.id = h.group_id
      UNION ALL
      SELECT i.chain_code, h.low, h.high, h.valid_from,
             lead(h.valid_from) OVER (PARTITION BY h.item_id ORDER BY h.valid_from)
      FROM price_range_history h JOIN items i ON i.id = h.item_id
      UNION ALL
      SELECT i.chain_code, e.eff, e.eff, h.valid_from,
             coalesce(lead(h.valid_from) OVER (PARTITION BY h.store_id, h.item_id ORDER BY h.valid_from),
                      i.ranges_since)
      FROM store_exception_history h JOIN items i ON i.id = h.item_id
      CROSS JOIN LATERAL (SELECT CASE WHEN h.available IS FALSE THEN NULL
                                      ELSE coalesce(h.special_price, h.price) END AS eff) e
    )
    SELECT x.chain_code, ch.name AS chain_name, d.d::text AS date,
           min(x.low)::float8 AS min, max(x.high)::float8 AS max
    FROM days d
    JOIN changes x ON x.valid_from <= d.d AND (x.until IS NULL OR x.until > d.d)
    JOIN chains ch ON ch.code = x.chain_code
    WHERE x.low IS NOT NULL
    GROUP BY x.chain_code, ch.name, d.d
    ORDER BY x.chain_code, d.d`;
  const series = new Map<string, { chain: string; chain_name: string; points: any[] }>();
  for (const r of rows as any[]) {
    if (!series.has(r.chain_code)) series.set(r.chain_code, { chain: r.chain_code, chain_name: r.chain_name, points: [] });
    series.get(r.chain_code)!.points.push({ date: r.date, min: r.min, max: r.max });
  }
  return { approximate: true, series: [...series.values()] };
}


// ---------------------------------------------------------------- how prices move

const percent = (log: number) => Math.round((Math.exp(log) - 1) * 10000) / 100;

/** Changes of regular food prices since `days` days before the newest one (price_trend.py). */
export async function trends(sql: Sql, days: number) {
  const [rows, movers] = await Promise.all([
    sql`
      WITH span AS (
        SELECT max(day) AS until, greatest(max(day) - ${days}::int, min(day)) AS since FROM price_trend WHERE kind = 'all'
      ),
      own AS (SELECT kind, name, min(day) AS first FROM price_trend GROUP BY kind, name)
      SELECT t.kind, t.name, c.name AS chain_name, t.day::text AS date, greatest(o.first, s.since)::text AS since,
             s.since::text AS span_from, s.until::text AS span_until,
             CASE WHEN t.day > s.since THEN t.change ELSE 0 END::float8 AS change
      FROM span s JOIN price_trend t ON t.day BETWEEN s.since AND s.until
      JOIN own o ON o.kind = t.kind AND o.name = t.name
      LEFT JOIN chains c ON t.kind = 'chain' AND c.code = t.name
      ORDER BY t.kind, t.name, t.day`,
    sql`
      SELECT p.id, p.name, p.brand, p.size_amount::float8 AS amount, p.size_unit, m.change::float8 AS change,
             m.old_price::float8 AS old_price, m.new_price::float8 AS new_price, m.chains
      FROM price_movers m JOIN products p ON p.id = m.product_id ORDER BY abs(m.change) DESC, p.id`,
  ]);
  if (!rows.length) return { from: null, until: null, change: null, points: [], departments: [], chains: [], up: [], down: [] };
  const sums = new Map<string, { row: any; sum: number }>();
  const points: { date: string; change: number }[] = [];
  for (const r of rows as any[]) {
    const s = sums.get(r.kind + r.name) ?? { row: r, sum: 0 };
    s.sum += r.change;
    sums.set(r.kind + r.name, s);
    if (r.kind === "all") points.push({ date: r.date, change: percent(s.sum) });
  }
  const of = (kind: string) => [...sums.values()].filter((s) => s.row.kind === kind).sort((a, b) => b.sum - a.sum);
  const product = (r: any) => ({
    key: `p:${r.id}`,
    name: tidyName(r.name, r.brand),
    brand: tidyBrand(r.brand),
    ...(niceSize(r.amount, r.size_unit) ?? { quantity: null, unit: null }),
    change: Math.round(r.change * 1000) / 10,
    old_price: r.old_price,
    new_price: r.new_price,
    chains: r.chains,
  });
  return {
    from: rows[0].span_from,
    until: rows[0].span_until,
    change: points[points.length - 1].change,
    points,
    departments: of("department").map((s) => ({ name: s.row.name, change: percent(s.sum) })),
    chains: of("chain").map((s) => ({ chain: s.row.name, chain_name: s.row.chain_name, change: percent(s.sum), from: s.row.since })),
    up: movers.filter((r: any) => r.change > 0).map(product),
    down: movers.filter((r: any) => r.change < 0).map(product),
  };
}

/** The current leaflets of every chain, and the page of each chain that has them. */
export async function leaflets(sql: Sql) {
  const rows = await sql`
    WITH today AS (SELECT (now() AT TIME ZONE 'Europe/Zagreb')::date AS day)
    SELECT p.chain_code AS chain, c.name AS chain_name, p.page, p.state, p.checked::text AS checked,
           l.title, l.valid_from::text AS valid_from, l.valid_to::text AS valid_to, l.url, l.frame_url, l.pictures, l.cover
    FROM leaflet_pages p CROSS JOIN today JOIN chains c ON c.code = p.chain_code
    LEFT JOIN leaflets l ON l.chain_code = p.chain_code AND l.valid_to >= today.day
    ORDER BY c.name, coalesce(l.valid_from, date_trunc('month', l.valid_to)::date), l.valid_to, l.url`;
  const chains = new Map<string, any>();
  for (const r of rows as any[]) {
    let c = chains.get(r.chain);
    if (!c) chains.set(r.chain, (c = { chain: r.chain, chain_name: r.chain_name, page: r.page, readable: r.state === "ok" || r.state === "none", checked: r.checked, leaflets: [] }));
    if (r.url) c.leaflets.push({ title: r.title, valid_from: r.valid_from, valid_to: r.valid_to, url: r.url, frame_url: r.frame_url, pictures: r.pictures ?? [], cover: r.cover });
  }
  return { chains: [...chains.values()] };
}

/** categories.id below this: food and drink (catalog.py). */
const FOOD_BELOW = 100;

/** Special offers that start in the next days, soonest first. key = null: we do not know the product. */
export async function comingOffers(sql: Sql) {
  const rows = await sql`
    SELECT o.chain_code AS chain, c.name AS chain_name, o.name, o.size, o.price::float8 AS price, o.now_price::float8 AS now_price,
           o.valid_from::text AS valid_from, o.valid_to::text AS valid_to, o.product_id, coalesce(p.cat < ${FOOD_BELOW}, false) AS food
    FROM coming_offers o JOIN chains c ON c.code = o.chain_code LEFT JOIN products p ON p.id = o.product_id
    WHERE o.valid_from > (now() AT TIME ZONE 'Europe/Zagreb')::date
    ORDER BY o.valid_from, (o.product_id IS NULL), o.price / nullif(o.now_price, 0) NULLS LAST, o.name`;
  return { offers: rows.map(({ product_id, ...o }: any) => ({ key: product_id ? `p:${product_id}` : null, ...o })) };
}

/**
 * Food prices since May 2025 on two days a month (price_index.py). values are logarithms added up
 * since the first day, so the change between any two days i < j is exp(values[j] - values[i]) - 1;
 * null before a chain's first day. For region "gap": how much dearer the coast is that day (ln).
 */
export async function priceIndex(sql: Sql) {
  const rows = await sql`
    SELECT x.day::text AS day, x.region, x.kind, x.name, c.name AS chain_name, x.change
    FROM price_index x LEFT JOIN chains c ON x.kind = 'chain' AND c.code = x.name ORDER BY x.day`;
  const days = [...new Set((rows as any[]).map((r) => r.day as string))];
  const at = new Map(days.map((d, i) => [d, i]));
  const series = new Map<string, { region: string; kind: string; name: string; chain_name: string | null; values: (number | null)[] }>();
  for (const r of rows as any[]) {
    const id = `${r.region}|${r.kind}|${r.name}`;
    let s = series.get(id);
    if (!s) series.set(id, (s = { region: r.region, kind: r.kind, name: r.name, chain_name: r.chain_name, values: Array(days.length).fill(null) }));
    s.values[at.get(r.day)!] = r.change;
  }
  const round = (x: number) => Math.round(x * 1e5) / 1e5;
  for (const s of series.values()) {
    if (s.region === "gap") {
      s.values = s.values.map((x) => (x === null ? null : round(x)));
      continue;
    }
    // A change is against the day before, so the first known price is one day earlier.
    const first = s.values.findIndex((x) => x !== null);
    let sum = 0;
    s.values = s.values.map((x, i) => (i < first - 1 ? null : i < first ? 0 : round((sum += x ?? 0))));
  }
  return { days, series: [...series.values()] };
}
