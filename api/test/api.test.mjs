// End-to-end tests of the price API against a running Worker (wrangler dev) and a database
// loaded from a real Cijene.dev archive. Run by .github/workflows/test-api.yml.
//   BASE_URL=http://127.0.0.1:8787 node --test test/api.test.mjs
// Optional: EXPECT_DATE=2026-11-20 (latest archive day loaded), TIMINGS_FILE=path.md

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";

const BASE = (process.env.BASE_URL ?? "http://127.0.0.1:8787") + "/api/v1";
const ZAGREB = { lat: 45.8131, lon: 15.9775 };
const PRECISIONS = ["address", "street", "town"];
const TARGET_MS = 300;
const timings = [];

async function call(path, init) {
  const t0 = performance.now();
  const res = await fetch(BASE + path, init);
  const text = await res.text();
  const ms = performance.now() - t0;
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { res, body, ms };
}

/** Call once to warm up, then 5 times; record the median time. */
async function timed(label, path, init) {
  await call(path, init);
  const runs = [];
  let last;
  for (let i = 0; i < 5; i++) {
    last = await call(path, init);
    runs.push(last.ms);
  }
  runs.sort((a, b) => a - b);
  timings.push({ label, median: runs[2], max: runs[4] });
  return last;
}

const qs = (o) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString();
const json = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function assertError(r, status, code) {
  assert.equal(r.res.status, status, JSON.stringify(r.body));
  assert.equal(typeof r.body.error, "string");
  assert.ok(r.body.error.length > 5);
  if (code) assert.equal(r.body.code, code);
}

function assertStore(s) {
  for (const f of ["id", "chain", "chain_name", "lat", "lon", "distance_km", "location_precision", "price_date"])
    assert.ok(s[f] !== undefined && s[f] !== null, `store field ${f} missing: ${JSON.stringify(s)}`);
  assert.ok(PRECISIONS.includes(s.location_precision), s.location_precision);
  assert.match(s.price_date, /^\d{4}-\d{2}-\d{2}$/);
}

const log = (...a) => console.log("   ", ...a);

// Products found by search, used by later tests.
const picked = {};

before(async () => {
  // For a few everyday searches: of the products in 2+ chains, the one sold in the most stores
  // within 5 km of Zagreb centre (so the basket is a realistic shopping list, not e.g.
  // seasonal coloured eggs that only 13 stores sell).
  for (const q of ["mlijeko", "kruh", "jaja", "coca cola", "nutella", "banana"]) {
    const r = await call("/search?" + qs({ q, limit: 30 }));
    assert.equal(r.res.status, 200, JSON.stringify(r.body));
    let best = null;
    for (const cand of r.body.results.filter((x) => x.chains.length >= 2).slice(0, 15)) {
      const pr = await call(`/products/${encodeURIComponent(cand.key)}/prices?` + qs({ ...ZAGREB, radius_km: 5 }));
      cand.nearby_stores = pr.body.prices.filter((x) => x.available).length;
      if (!best || cand.nearby_stores > best.nearby_stores) best = cand;
    }
    if (best) picked[q] = best;
  }
  // One product sold by a single chain only (to get incomplete baskets).
  // Searched without a chain filter: with one, every result shows only that chain.
  // Everyday products fill the first results, so look through a few searches.
  for (const q of ["mlijeko", "jogurt", "sir", "kruh", "keksi"]) {
    const all = await call("/search?" + qs({ q, limit: 50 }));
    picked.single = all.body.results.find((r) => r.chains.length === 1);
    if (picked.single) break;
  }
  log("picked products:");
  for (const [q, p] of Object.entries(picked))
    if (p) log(`  ${q}: ${p.key} "${p.name}" chains=${p.chains.join(",")} ${p.min_price}-${p.max_price} EUR, in ${p.nearby_stores ?? "?"} stores within 5 km`);
});

after(() => {
  const lines = [
    "| endpoint | median ms | max ms | under 300 ms |",
    "|---|---:|---:|:---:|",
    ...timings.map((t) => `| ${t.label} | ${t.median.toFixed(0)} | ${t.max.toFixed(0)} | ${t.median <= TARGET_MS ? "yes" : "NO"} |`),
  ];
  console.log("\nTIMINGS (warm, 5 runs each)\n" + lines.join("\n"));
  if (process.env.TIMINGS_FILE) writeFileSync(process.env.TIMINGS_FILE, "## API timings\n\n" + lines.join("\n") + "\n");
});

// ---------------------------------------------------------------- meta

test("meta: chains, dates and data credit", async () => {
  const r = await timed("GET /meta", "/meta");
  assert.equal(r.res.status, 200);
  assert.equal(r.body.data_credit, "Podaci: Cijene.dev");
  assert.match(r.body.latest_price_date, /^\d{4}-\d{2}-\d{2}$/);
  if (process.env.EXPECT_DATE) assert.equal(r.body.latest_price_date, process.env.EXPECT_DATE);
  const codes = r.body.chains.map((c) => c.code);
  for (const c of ["kaufland", "konzum", "lidl", "spar"]) assert.ok(codes.includes(c), `chain ${c} missing`);
  for (const c of r.body.chains) {
    assert.ok(c.stores > 0 && c.name);
    assert.ok(c.price_date <= r.body.latest_price_date);
  }
  log(JSON.stringify(r.body));
});

// ---------------------------------------------------------------- search

test("search: finds milk, groups by EAN across chains", async () => {
  const r = await timed("GET /search?q=mlijeko", "/search?q=mlijeko");
  assert.equal(r.res.status, 200);
  assert.ok(r.body.results.length > 0 && r.body.results.length <= 20);
  const keys = new Set();
  for (const x of r.body.results) {
    assert.match(x.key, /^(p:\d+|item:\d+)$/);
    assert.ok(!keys.has(x.key), "duplicate key " + x.key);
    keys.add(x.key);
    for (const f of ["image_url", "thumb_url", "image_credit", "similar_group", "per_kg", "unit_price_per"]) assert.ok(f in x, f);
    if (x.image_url) assert.ok(x.image_credit, "photo without credit");
    if (x.similar_group) assert.match(x.similar_group, /^g:\d+$/);
    assert.ok(Array.isArray(x.chains) && x.chains.length >= 1);
    assert.ok(x.min_price === null || x.min_price <= x.max_price);
    assert.ok("brand" in x && "quantity" in x && "unit" in x);
  }
  assert.ok(Object.values(picked).some((p) => p && p.chains.length >= 2), "no product found in 2+ chains");
  log(`${r.body.results.length} results, first: ${JSON.stringify(r.body.results[0])}`);
});

test("search: food before non-food (milk before sun lotion and body milk)", async () => {
  const nonFood = /sun[cč]|nivea|becutan|spf|\bzf ?\d|za tijelo|ambre|ecran|garnier|afrodita/i;
  const r = await call("/search?" + qs({ q: "mlijeko", limit: 50 }));
  assert.equal(r.res.status, 200);
  const flags = r.body.results.map((x) => nonFood.test(x.name) || /za ti(j|\.)|lactovit/i.test(x.name));
  assert.ok(!flags.slice(0, 10).includes(true),
    "non-food among the first 10: " + r.body.results.slice(0, 10).map((x) => x.name).join(" | "));
  // Food with "sun" in it (sunflower oil) is not pushed down.
  const ulje = await call("/search?" + qs({ q: "suncokretovo ulje", limit: 5 }));
  assert.ok(ulje.body.results.length > 0 && !nonFood.test(ulje.body.results[0].name.replace(/sun[cč]okret/i, "")));
  log(`mlijeko: ${flags.filter(Boolean).length} non-food of ${flags.length}, none in the first 10`);
  // Everyday milk sold by several chains comes first, before one-chain oddities.
  assert.ok(r.body.results[0].chains.length >= 2,
    "first milk result is sold by one chain only: " + r.body.results.slice(0, 5).map((x) => `${x.name} (${x.chains})`).join(" | "));
  log(`mlijeko first 5: ${r.body.results.slice(0, 5).map((x) => `${x.name} [${x.chains.length}]`).join(" | ")}`);
});

test("search: the food itself before tools, toys and words hidden inside other words", async () => {
  // From the live scan of 5 Dec 2026: egg dye/plates/cutters, toasters, Jameson for "meso",
  // apple juice and apple cutters before apples (named "Jabuka").
  const wrong = /boj[ae] za|tanjur|reza[čc]|toster|jameson|pre[šs]a za|sok od|pinceta|igra[čc]ka|za ma[čc]|za pse|hra\.|drven|ku[čc]ica|medo|whiskas|felix|kitty/i;
  for (const q of ["jaja", "tost", "meso", "jabuke", "krumpir", "riba", "med"]) {
    const r = await call("/search?" + qs({ q, limit: 10 }));
    assert.equal(r.res.status, 200);
    const top = r.body.results.slice(0, 3).map((x) => x.name);
    assert.ok(!top.some((n) => wrong.test(n)), `${q}: ${top.join(" | ")}`);
    log(`${q}: ${top.join(" | ")}`);
  }
});

test("search: a word finds its own kind of goods first", async () => {
  // Frozen fries are sold by 16 chains, each chain's loose potatoes by one.
  for (const [q, want] of [["krumpir", "povrce"], ["jabuka", "voce"], ["mlijeko", "mlijeko"], ["jaja", "jaja"], ["kruh", "kruh"]]) {
    const r = await call("/search?" + qs({ q, limit: 5, ...NEAR }));
    log(`${q}: ${r.body.results.map((x) => `${x.name} [${x.category}]`).join(" | ")}`);
    assert.equal(r.body.results[0].category, want, q);
  }
});

test("search: fish by kind for 'riba', and snacks after the food they taste of", async () => {
  // Fresh fish is named by its kind (oslić, srdela, losos...), rarely "riba".
  const fish = await call("/search?" + qs({ q: "riba", limit: 10 }));
  assert.equal(fish.res.status, 200);
  const fishNames = fish.body.results.map((x) => x.name);
  assert.ok(fishNames.some((n) => /osli[cć]|srdel|losos|tuna|bakalar|orad|brancin|sku[sš]|pastrv|sardin/i.test(n)), fishNames.join(" | "));
  log(`riba: ${fishNames.slice(0, 5).join(" | ")}`);
  // "čips paprika", "kreker sir", "puding vanilija": the spice, cheese or vanilla first.
  const snack = /[čc]ips|chips|flips|smoki|kreker|cracker|grickalic|pringles|bombon|puding/i;
  for (const q of ["paprika", "sir", "kikiriki"]) {
    const r = await call("/search?" + qs({ q, limit: 10 }));
    assert.equal(r.res.status, 200);
    const top = r.body.results.slice(0, 3).map((x) => x.name);
    assert.ok(!top.some((n) => snack.test(n)), `${q}: ${top.join(" | ")}`);
    log(`${q}: ${top.join(" | ")}`);
  }
  // Other names: walnuts are "Orah", fresh chicken "Pileći file"; baby formula and "čokolada s
  // alpskim mlijekom" after milk itself.
  const nuts = await call("/search?" + qs({ q: "orasi", limit: 5 }));
  const nutNames = nuts.body.results.slice(0, 3).map((x) => x.name);
  assert.ok(nutNames.some((n) => /\bora(h|si)\b/i.test(n)), `orasi: ${nutNames.join(" | ")}`);
  log(`orasi: ${nutNames.join(" | ")}`);
  const chicken = await call("/search?" + qs({ q: "piletina", limit: 10 }));
  const chickenNames = chicken.body.results.map((x) => x.name);
  assert.ok(chickenNames.some((n) => /\bpile(ći|ci|ća|ca|će|ce)?\b/i.test(n)), `piletina: ${chickenNames.join(" | ")}`);
  assert.ok(!chickenNames.slice(0, 3).some((n) => /noodles/i.test(n)), `piletina: ${chickenNames.join(" | ")}`);
  log(`piletina: ${chickenNames.slice(0, 5).join(" | ")}`);
  const milk = await call("/search?" + qs({ q: "mlijeko", limit: 6 }));
  const milkNames = milk.body.results.map((x) => x.name);
  assert.ok(!milkNames.some((n) => /formula|alpskim|\bnan\b|optipro|dojen|[čc]okol/i.test(n)), `mlijeko: ${milkNames.join(" | ")}`);
  // Soups, milk desserts and beer carry food names too ("Juha s griz okruglicama", "Pivo Zlatni Med.").
  for (const [q, bad] of [["griz", /juh|desert/i], ["med", /\bpiv/i]]) {
    const r = await call("/search?" + qs({ q, limit: 6 }));
    const top = r.body.results.slice(0, 3).map((x) => x.name);
    assert.ok(!top.some((n) => bad.test(n)), `${q}: ${top.join(" | ")}`);
    log(`${q}: ${top.join(" | ")}`);
  }
  // Eggs: Easter decorations ("JAJA DEKO", "SET JAJA PVC") and mayonnaise "od svj. jaja" after real eggs.
  const eggs = await call("/search?" + qs({ q: "jaja", limit: 8 }));
  const eggNames = eggs.body.results.slice(0, 5).map((x) => x.name);
  assert.ok(!eggNames.some((n) => /deko|\bset\b|pvc|u boji|ko[sš]ar|majonez|tijesto|tjestenin|[čc]ok|figur/i.test(n)), `jaja: ${eggNames.join(" | ")}`);
  assert.ok(eggNames.some((n) => /\b(10|6|15)\/1\b|10 ?kom/i.test(n)), `jaja: ${eggNames.join(" | ")}`);
  log(`jaja: ${eggNames.join(" | ")}`);
  const soup = await call("/search?" + qs({ q: "juha", limit: 5 }));
  assert.ok(soup.body.results.length > 0 && /juh/i.test(soup.body.results[0].name), "juha still finds soup");
  // Searching for the snack itself still finds it first.
  const chips = await call("/search?" + qs({ q: "čips paprika", limit: 5 }));
  assert.ok(chips.body.results.length > 0 && snack.test(chips.body.results[0].name));
});

test("search: ignores case and č/ć/š/ž/đ", async () => {
  const variants = ["čokolada", "cokolada", "ČOKOLADA", "CoKoLaDa"];
  const sets = [];
  for (const q of variants) {
    const r = await call("/search?" + qs({ q, limit: 10 }));
    assert.equal(r.res.status, 200);
    assert.ok(r.body.results.length > 0, q);
    sets.push(r.body.results.map((x) => x.key).join(","));
  }
  for (const s of sets) assert.equal(s, sets[0]);
  const r2 = await timed("GET /search?q=čokolada", "/search?" + qs({ q: "čokolada" }));
  assert.equal(r2.res.status, 200);
});

test("search: several words and chain filter", async () => {
  const r = await timed("GET /search?q=dukat mlijeko&chains=konzum,spar", "/search?" + qs({ q: "dukat mlijeko", chains: "konzum,spar" }));
  assert.equal(r.res.status, 200);
  let named = 0;
  for (const x of r.body.results) {
    assert.ok(x.chains.every((c) => ["konzum", "spar"].includes(c)), x.chains.join());
    if (`${x.name} ${x.brand ?? ""}`.toLowerCase().includes("dukat")) named++;
  }
  // The name shown is one chain's; another chain may leave the brand out ("Alpsko mlijeko ...
  // bez laktoze" is Dukat's), so most results, not all, show "Dukat".
  assert.ok(r.body.results.length > 0 && named >= 0.7 * r.body.results.length,
    `${named} of ${r.body.results.length}: ${r.body.results.map((x) => x.name).join(" | ")}`);
  log(`${r.body.results.length} results`);
});

test("search: by barcode and by brand", async () => {
  // Any product with a real barcode, found among milk and coffee.
  const some = [...(await call("/search?q=mlijeko&limit=50")).body.results, ...(await call("/search?q=kava&limit=50")).body.results];
  const p = some.find((r) => r.ean);
  assert.ok(p, "no product with a barcode");
  for (const code of [p.ean, p.ean.replace(/^0+/, "")].filter((c) => c.length >= 8)) {
    const r = await timed("GET /search?q=<barcode>", "/search?q=" + code);
    assert.deepEqual(r.body.results.map((x) => x.key), [p.key], `barcode ${code}`);
  }
  assert.deepEqual((await call("/search?q=99999999999")).body.results, []);
  const b = some.find((r) => r.brand && /^[\p{L}]{4,}$/u.test(r.brand));
  const r = await timed("GET /search?q=<brand>", "/search?limit=50&q=" + encodeURIComponent(b.brand));
  assert.ok(r.body.results.length > 0, b.brand);
  log(`brand ${b.brand}: ${r.body.results.length} products, first ${r.body.results[0].name}`);
  const both = await call("/search?limit=50&q=" + encodeURIComponent(`${b.brand} mlijeko`));
  assert.equal(both.res.status, 200);
});

test("search: errors", async () => {
  assertError(await call("/search?q=a"), 400, "query_too_short");
  assertError(await call("/search"), 400, "query_too_short");
  assertError(await call("/search?q=mlijeko&limit=500"), 400, "invalid_parameter");
  assertError(await call("/search?q=mlijeko&chains=" + encodeURIComponent("konzum;drop")), 400, "invalid_parameter");
});

// ---------------------------------------------------------------- stores near

test("stores/near: Zagreb, 3 km, sorted by distance", async () => {
  const r = await timed("GET /stores/near (Zagreb 3 km)", "/stores/near?" + qs(ZAGREB));
  assert.equal(r.res.status, 200);
  const s = r.body.stores;
  assert.ok(s.length > 0, "no stores near Zagreb centre");
  let prev = -1;
  for (const x of s) {
    assertStore(x);
    assert.ok(x.distance_km <= 3.0 + 1e-6, `${x.distance_km} km`);
    // Nearest first; stores known only by their town (no real distance) come after the others.
    const rank = x.distance_km + (x.location_precision === "town" ? 1000 : 0);
    assert.ok(rank >= prev);
    prev = rank;
  }
  const byChain = {};
  for (const x of s) byChain[x.chain] = (byChain[x.chain] ?? 0) + 1;
  log(`${s.length} stores within 3 km: ${JSON.stringify(byChain)}; nearest: ${JSON.stringify(s[0])}`);
  const r10 = await timed("GET /stores/near (Zagreb 10 km)", "/stores/near?" + qs({ ...ZAGREB, radius_km: 10 }));
  assert.ok(r10.body.stores.length >= s.length);
  log(`${r10.body.stores.length} stores within 10 km`);
});

test("stores/near: errors", async () => {
  assertError(await call("/stores/near?" + qs({ ...ZAGREB, radius_km: 31 })), 400, "invalid_parameter");
  assertError(await call("/stores/near?" + qs({ ...ZAGREB, radius_km: 0 })), 400, "invalid_parameter");
  assertError(await call("/stores/near?lat=45.8"), 400, "missing_location");
  assertError(await call("/stores/near?lat=abc&lon=15"), 400, "invalid_parameter");
  assertError(await call("/stores/near?lat=95&lon=15"), 400, "invalid_parameter");
});

// ---------------------------------------------------------------- product prices

test("products/{key}/prices: cheapest first near Zagreb", async () => {
  const p = Object.values(picked).filter(Boolean).sort((a, b) => b.chains.length - a.chains.length)[0];
  const path = `/products/${encodeURIComponent(p.key)}/prices?` + qs({ ...ZAGREB, radius_km: 5 });
  const r = await timed("GET /products/{key}/prices (5 km)", path);
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.product.key, p.key);
  assert.ok(r.body.product.name);
  const prices = r.body.prices;
  assert.ok(prices.length > 0, "no nearby prices for " + p.key);
  let prev = { available: true, effective_price: 0 };
  const seen = new Set();
  for (const x of prices) {
    assertStore(x.store);
    assert.ok(!seen.has(x.store.id), "store twice");
    seen.add(x.store.id);
    assert.equal(x.effective_price, x.special_price ?? x.price);
    assert.equal(x.price_date, x.store.price_date);
    assert.equal(typeof x.available, "boolean");
    if (prev.available === x.available) assert.ok(x.effective_price >= prev.effective_price);
    else assert.ok(prev.available && !x.available, "unavailable listed before available");
    prev = x;
  }
  const chains = [...new Set(prices.map((x) => x.store.chain))];
  log(`${p.key} "${r.body.product.name}": ${prices.length} stores, chains ${chains.join(",")}, ` +
      `cheapest ${prices[0].effective_price} EUR at ${prices[0].store.chain} ${prices[0].store.address}, ` +
      `dearest ${prices[prices.length - 1].effective_price} EUR`);
});

test("products/{key}/prices: errors", async () => {
  assertError(await call("/products/abc/prices?" + qs(ZAGREB)), 400, "invalid_key");
  assertError(await call("/products/ean:0000000000000/prices?" + qs(ZAGREB)), 404, "product_not_found");
  assertError(await call("/products/item:2000000000/prices?" + qs(ZAGREB)), 404, "product_not_found");
  assertError(await call("/products/ean:3850104047019/prices"), 400, "missing_location");
  assertError(await call("/products/g:1/prices?" + qs(ZAGREB)), 400, "invalid_key");
});

// ---------------------------------------------------------------- basket

test("basket: complete stores first, totals add up", async () => {
  const keys = ["mlijeko", "kruh", "jaja", "coca cola", "nutella"].map((q) => picked[q]).filter(Boolean);
  assert.ok(keys.length >= 3, "too few products picked");
  const items = keys.map((p, i) => ({ key: p.key, qty: i === 0 ? 2 : 1 }));
  const r = await timed("POST /basket (5 items, 5 km)", "/basket", json({ items, ...ZAGREB, radius_km: 5 }));
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  checkBasket(r.body, items);
  const complete = r.body.stores.filter((s) => s.complete);
  log(`${r.body.stores.length} stores, ${complete.length} complete`);
  // How many nearby stores have each product, per chain (explains the number of complete stores).
  for (const p of keys) {
    const has = r.body.stores.filter((s) => s.lines.some((l) => l.key === p.key));
    const byChain = {};
    for (const s of r.body.stores) {
      const c = (byChain[s.store.chain] ??= { has: 0, of: 0 });
      c.of++;
      if (s.lines.some((l) => l.key === p.key)) c.has++;
    }
    log(`  ${p.key} "${p.name}": in ${has.length} of ${r.body.stores.length} stores; ` +
        Object.entries(byChain).map(([c, v]) => `${c} ${v.has}/${v.of}`).join(", "));
  }
  for (const s of r.body.stores.slice(0, 5))
    log(`  ${s.store.chain} ${s.store.address} (${s.store.distance_km} km): ${s.total} EUR, missing ${s.missing.length}`);
});

test("basket: a one-chain product makes other chains incomplete, never ranked above", async () => {
  assert.ok(picked.single, "no single-chain product found");
  const items = [picked.mlijeko, picked.single].filter(Boolean).map((p) => ({ key: p.key, qty: 1 }));
  const r = await timed("POST /basket (2 items, 10 km)", "/basket", json({ items, ...ZAGREB, radius_km: 10 }));
  assert.equal(r.res.status, 200);
  checkBasket(r.body, items);
  assert.ok(r.body.stores.some((s) => !s.complete), "expected some incomplete stores");
});

test("basket: 50 items is the limit", async () => {
  const keys = [];
  for (const q of ["mlijeko", "sir", "jogurt", "kruh", "pivo", "sok"]) {
    const r = await call("/search?" + qs({ q, limit: 10 }));
    keys.push(...r.body.results.map((x) => x.key));
  }
  const items = [...new Set(keys)].slice(0, 50).map((key) => ({ key, qty: 1 }));
  const r = await timed(`POST /basket (${items.length} items, 5 km)`, "/basket", json({ items, ...ZAGREB, radius_km: 5 }));
  assert.equal(r.res.status, 200);
  checkBasket(r.body, items);
  const tooMany = Array.from({ length: 51 }, (_, i) => ({ key: `item:${i + 1}`, qty: 1 }));
  assertError(await call("/basket", json({ items: tooMany, ...ZAGREB })), 400, "too_many_items");
});

test("basket in the whole country: the best shop of each chain, same total as the basket there", async () => {
  const items = ["mlijeko", "kruh", "jaja", "coca cola", "nutella"].map((q) => picked[q]).filter(Boolean).map((p, i) => ({ key: p.key, qty: i + 1, match: i % 2 ? "similar" : "exact" }));
  const r = await timed("POST /basket/country (5 items)", "/basket/country", json({ items, ...ZAGREB }));
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  const { chains, stores_compared, stores_complete } = r.body;
  assert.equal(new Set(chains.map((c) => c.store.chain)).size, chains.length);
  assert.ok(chains.length >= 3 && stores_complete <= stores_compared, JSON.stringify(r.body).slice(0, 300));
  for (const c of chains) {
    const one = await call("/basket", json({ items, ...ZAGREB, radius_km: 30, stores: String(c.store.id) }));
    assert.equal(one.body.stores[0].total, c.total, `${c.store.chain} ${c.store.id}`);
    assert.equal(one.body.stores[0].lines.length, c.found);
  }
  // No shop near the centre is better than its chain's best one.
  const near = await call("/basket", json({ items, ...ZAGREB, radius_km: 30, max_stores: 200 }));
  for (const s of near.body.stores) {
    const c = chains.find((x) => x.store.chain === s.store.chain);
    if (s.lines.length) assert.ok(c.found > s.lines.length || (c.found === s.lines.length && c.total <= s.total + 0.001), `${s.store.id} is better than ${c.store.id}`);
  }
  log(`${stores_compared} stores, ${stores_complete} complete; ` + chains.map((c) => `${c.store.chain} ${c.total} (${c.found}, ${c.same_total}x)`).join(", "));
});

test("differences inside a chain", async () => {
  const all = await timed("GET /chain-differences", "/chain-differences");
  assert.equal(all.res.status, 200, JSON.stringify(all.body));
  assert.ok(all.body.chains.length >= 3 && !all.body.products.length);
  for (const c of all.body.chains) {
    assert.ok(c.differ <= c.products);
    const r = await call("/chain-differences?chain=" + c.chain);
    log(`${c.chain}: ${c.differ} of ${c.products}; ` + r.body.products.slice(0, 2).map((p) => `${p.name} ${p.low.price} to ${p.high.price}`).join(", "));
    for (const p of r.body.products) assert.ok(p.low.price < p.high.price && p.high.price <= 3 * p.low.price && p.low.shops + p.high.shops <= p.shops, JSON.stringify(p));
  }
  assertError(await call("/chain-differences?chain=a%27b"), 400, "invalid_parameter");
});

test("travel times: real ones from the free server, or a clear answer that it is busy", async () => {
  const to = [{ lat: 45.8131, lon: 15.9772 }, { lat: 45.7785, lon: 15.9959 }];
  const r = await timed("POST /travel", "/travel", json({ mode: "bike", from: ZAGREB, to }));
  log(JSON.stringify(r.body));
  if (r.res.status === 200) {
    assert.equal(r.body.minutes.length, 3);
    assert.ok(r.body.minutes[0][0] === 0 && r.body.minutes[0][2] > 1 && r.body.km[0][2] > 0.5, JSON.stringify(r.body));
  } else assertError(r, 503, "travel_unavailable");
  assertError(await call("/travel", json({ mode: "plane", from: ZAGREB, to })), 400, "invalid_parameter");
  assertError(await call("/travel", json({ from: ZAGREB, to: [] })), 400, "invalid_parameter");
  assertError(await call("/travel", json({ from: { lat: "1", lon: 2 }, to })), 400, "invalid_parameter");
});

test("basket: errors", async () => {
  assertError(await call("/basket", { method: "POST", body: "{nije json" }), 400, "invalid_json");
  assertError(await call("/basket", json({ items: [], ...ZAGREB })), 400, "empty_basket");
  assertError(await call("/basket", json({ items: [{ key: "x" }], ...ZAGREB })), 400, "invalid_key");
  assertError(await call("/basket", json({ items: [{ key: "item:1", qty: -1 }], ...ZAGREB })), 400, "invalid_quantity");
  assertError(await call("/basket", json({ items: [{ key: "item:1", qty: 1 }] })), 400, "missing_location");
  assertError(await call("/basket", json({ items: [{ key: "item:1" }], ...ZAGREB, radius_km: 50 })), 400, "invalid_parameter");
});

function checkBasket(body, items) {
  let seenIncomplete = false;
  let prev = null;
  for (const s of body.stores) {
    assertStore(s.store);
    assert.equal(s.complete, s.missing.length === 0);
    assert.equal(s.lines.length + s.missing.length, items.length);
    for (const m of s.missing) assert.ok(typeof m === "object" && typeof m.key === "string" && "name" in m);
    for (const l of s.lines) {
      assert.ok(l.match === "exact" || l.match === "similar");
      if (l.match === "similar") assert.ok(l.used && /^p:\d+$/.test(l.used.key) && typeof l.used.substitute === "boolean");
      else assert.equal(l.used, undefined);
    }
    const sum = s.lines.reduce((a, l) => a + Math.round(l.line_total * 100), 0) / 100;
    assert.equal(s.total, sum);
    for (const l of s.lines) assert.equal(l.line_total, Math.round(l.effective_price * l.qty * 100) / 100);
    if (!s.complete) seenIncomplete = true;
    else assert.ok(!seenIncomplete, "complete store ranked after an incomplete one");
    if (prev && prev.complete === s.complete) {
      if (s.complete) assert.ok(s.total >= prev.total);
      else assert.ok(s.missing.length > prev.missing.length || (s.missing.length === prev.missing.length && s.total >= prev.total));
    }
    prev = s;
  }
}

// ---------------------------------------------------------------- history

test("products/{key}/history: daily min and max per chain", async () => {
  const p = picked.mlijeko ?? Object.values(picked).find(Boolean);
  const r = await timed("GET /products/{key}/history?days=90", `/products/${encodeURIComponent(p.key)}/history?days=90`);
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.series.length > 0);
  for (const s of r.body.series) {
    assert.ok(p.chains.includes(s.chain), s.chain);
    assert.ok(s.chain_name, "chain_name missing");
    assert.ok(s.points.length > 0);
    let prev = "";
    for (const pt of s.points) {
      assert.match(pt.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(pt.date > prev);
      prev = pt.date;
      assert.ok(pt.min <= pt.max && pt.min > 0);
    }
  }
  log(JSON.stringify(r.body).slice(0, 600));
  for (const d of [30, 365]) assert.equal((await call(`/products/${encodeURIComponent(p.key)}/history?days=${d}`)).res.status, 200);
  assertError(await call(`/products/${encodeURIComponent(p.key)}/history?days=45`), 400, "invalid_parameter");
  assertError(await call(`/products/ean:0000000000000/history`), 404, "product_not_found");
});

// ---------------------------------------------------------------- how prices move

test("trends: food prices together, by department and by chain", async () => {
  const r = await timed("GET /trends?days=30", "/trends?days=30");
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  const t = r.body;
  assert.ok(t.from < t.until, `${t.from} to ${t.until}`);
  assert.deepEqual([t.points[0].date, t.points[0].change], [t.from, 0]);
  assert.equal(t.points.at(-1).change, t.change);
  assert.ok(t.departments.length >= 6 && t.chains.length === 4, JSON.stringify(t).slice(0, 400));
  for (const x of [...t.departments, ...t.chains]) assert.ok(Math.abs(x.change) < 10, JSON.stringify(x));
  for (const p of [...t.up, ...t.down]) assert.ok(p.key.startsWith("p:") && p.name && p.old_price > 0 && p.new_price > 0);
  log(JSON.stringify(t).slice(0, 1200));
  assertError(await call("/trends?days=7"), 400, "invalid_parameter");
});

test("price index: added up since the first day", async () => {
  const r = await timed("GET /price-index", "/price-index");
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.days, ["2025-05-16", "2025-06-01", "2025-06-16"]);
  const of = (region, kind) => r.body.series.find((s) => s.region === region && s.kind === kind);
  assert.deepEqual(of("all", "all").values, [0, 0.01, 0.03]);
  assert.deepEqual(of("coast", "chain").values, [null, 0, 0.02]);
  assert.equal(of("coast", "chain").chain_name, "Konzum");
  assert.deepEqual(of("gap", "all").values, [0.001, null, 0.03]);
});

test("coming offers: only those that have not begun, with their product", async () => {
  const r = await timed("GET /coming-offers", "/coming-offers");
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  const [known, other] = r.body.offers;
  assert.equal(r.body.offers.length, 2, JSON.stringify(r.body));
  assert.ok(known.key.startsWith("p:") && known.price < known.now_price, JSON.stringify(known));
  assert.deepEqual([other.key, other.now_price, other.name], [null, null, "Nepoznato"]);
});

test("leaflets: the current ones by chain, ended ones left out", async () => {
  const r = await timed("GET /leaflets", "/leaflets");
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  const by = Object.fromEntries(r.body.chains.map((c) => [c.chain, c]));
  assert.deepEqual(by.konzum.leaflets.map((l) => l.title), ["Vrijedi", "Uskoro"]);
  assert.equal(by.konzum.leaflets[0].frame_url, "https://example.com/v");
  assert.deepEqual(by.konzum.leaflets[1].pictures, ["https://example.com/1.jpg", "https://example.com/2.jpg"]);
  assert.deepEqual([by.spar.readable, by.spar.leaflets], [false, []]);
});

// ---------------------------------------------------------------- CORS and unknown paths

test("CORS: allowed and refused origins", async () => {
  for (const origin of ["http://localhost:5173", "capacitor://localhost", "https://localhost"]) {
    const r = await call("/search?q=" + encodeURIComponent("mlijeko"), { headers: { Origin: origin } });
    assert.equal(r.res.headers.get("access-control-allow-origin"), origin);
    const pre = await fetch(BASE + "/basket", {
      method: "OPTIONS",
      headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" },
    });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get("access-control-allow-origin"), origin);
    assert.match(pre.headers.get("access-control-allow-methods"), /POST/);
  }
  const bad = await call("/meta", { headers: { Origin: "https://zlo.example.com" } });
  assert.equal(bad.res.headers.get("access-control-allow-origin"), null);
});

test("unknown path gives a JSON 404", async () => {
  assertError(await call("/nema-toga"), 404, "not_found");
});

// ---------------------------------------------------------------- v1.1

test("v1.1 keys: ean: alias resolves to the same p: product", async () => {
  const p = picked.mlijeko;
  const pr = await call(`/products/${encodeURIComponent(p.key)}/prices?` + qs(ZAGREB));
  assert.equal(pr.res.status, 200);
  assert.match(pr.body.product.key, /^p:\d+$/);
  for (const f of ["image_url", "thumb_url", "image_credit", "similar_group", "per_kg", "unit_price_per"])
    assert.ok(f in pr.body.product, f);
  for (const x of pr.body.prices) assert.ok("unit_price_per" in x);
  assert.ok(Array.isArray(pr.body.similar));
  if (p.ean) {
    const viaEan = await call(`/products/ean:${p.ean}/prices?` + qs(ZAGREB));
    assert.equal(viaEan.res.status, 200);
    assert.equal(viaEan.body.product.key, pr.body.product.key);
  }
  log(`product: ${JSON.stringify(pr.body.product)}`);
});

test("v1.1 product prices: similar products sold nearby", async () => {
  // A searched product with a similar group that has at least one other product nearby.
  const r = await call("/search?" + qs({ q: "mlijeko", limit: 50, ...ZAGREB, radius_km: 5 }));
  const withGroup = r.body.results.filter((x) => x.similar_group);
  assert.ok(withGroup.length > 0, "no milk product with a similar group");
  let shown = null;
  for (const cand of withGroup.slice(0, 10)) {
    const pr = await call(`/products/${encodeURIComponent(cand.key)}/prices?` + qs({ ...ZAGREB, radius_km: 5 }));
    if (pr.body.similar.length) {
      shown = { cand, pr };
      break;
    }
  }
  assert.ok(shown, "no similar products found nearby for 10 milk products");
  const { cand, pr } = shown;
  await timed("GET /products/{key}/prices with similar", `/products/${encodeURIComponent(cand.key)}/prices?` + qs({ ...ZAGREB, radius_km: 5 }));
  assert.ok(pr.body.similar.length <= 6);
  let prev = 0;
  for (const s of pr.body.similar) {
    assert.notEqual(s.key, pr.body.product.key);
    assert.equal(s.similar_group, pr.body.product.similar_group);
    assert.ok(s.effective_price > 0 && s.unit_price > 0);
    assert.ok(s.unit_price >= prev - 0.005);
    prev = s.unit_price;
    assertStore(s.store);
  }
  log(`${pr.body.product.name} (${pr.body.product.similar_group_label}): ` +
      pr.body.similar.map((s) => `${s.name} ${s.effective_price} EUR (${s.unit_price}/${s.unit_price_per}) at ${s.store.chain}`).join("; "));
});

test("v1.1 search: nearby price range; stores/near chains filter", async () => {
  const all = await call("/search?" + qs({ q: "coca cola", limit: 5 }));
  const near = await timed("GET /search?q=coca cola near Zagreb", "/search?" + qs({ q: "coca cola", limit: 5, ...ZAGREB, radius_km: 3 }));
  assert.equal(near.res.status, 200);
  const a = all.body.results[0];
  const n = near.body.results.find((x) => x.key === a.key);
  if (n && n.min_price !== null) assert.ok(n.min_price >= a.min_price && n.max_price <= a.max_price);
  const st = await timed("GET /stores/near?chains=lidl,spar", "/stores/near?" + qs({ ...ZAGREB, radius_km: 5, chains: "lidl,spar" }));
  assert.ok(st.body.stores.length > 0);
  for (const s of st.body.stores) assert.ok(["lidl", "spar"].includes(s.chain));
});

test("offers: discounts nearby, biggest first, food before the rest, true at the store shown", async () => {
  const r = await timed("GET /offers", "/offers?" + qs({ ...ZAGREB, radius_km: 5, limit: 30 }));
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.offers.length > 0 && r.body.offers.length <= 30);
  assert.equal(new Set(r.body.offers.map((o) => o.key)).size, r.body.offers.length, "a product twice");
  for (const o of r.body.offers) {
    assertStore(o.store);
    assert.ok(o.store.distance_km <= 5);
    assert.ok(o.special_price < o.regular_price, JSON.stringify(o));
    assert.ok(o.percent_off >= 5 && o.percent_off <= 80);
    assert.ok(Math.abs(o.percent_off - (1 - o.special_price / o.regular_price) * 100) <= 0.51);
    assert.equal(typeof o.weak, "boolean");
  }
  for (const o of r.body.offers.slice(0, 5)) {
    const p = await call(`/products/${encodeURIComponent(o.key)}/prices?` + qs({ ...ZAGREB, radius_km: 5 }));
    const there = p.body.prices.find((x) => x.store.id === o.store.id);
    assert.ok(there, `${o.name}: the store shown does not list it`);
    assert.equal(there.effective_price, o.special_price);
  }
  const lidl = await call("/offers?" + qs({ ...ZAGREB, radius_km: 5, chains: "lidl" }));
  assert.ok(lidl.body.offers.every((o) => o.store.chain === "lidl"));
  assertError(await call("/offers"), 400, "missing_location");
  assertError(await call("/offers?" + qs({ ...ZAGREB, limit: 500 })), 400, "invalid_parameter");
});

test("v1.1 places: towns of known stores", async () => {
  const r = await timed("GET /places?q=zag", "/places?q=zag");
  assert.equal(r.res.status, 200);
  assert.ok(r.body.places.length > 0 && r.body.places.length <= 10);
  assert.equal(r.body.places[0].name.toLowerCase(), "zagreb");
  for (const p of r.body.places) assert.ok(typeof p.lat === "number" && typeof p.lon === "number" && p.name);
  const r2 = await call("/places?q=" + encodeURIComponent("čako"));
  assert.equal(r2.res.status, 200);
  log(`zag: ${JSON.stringify(r.body.places.slice(0, 3))}; čako: ${JSON.stringify(r2.body.places.slice(0, 2))}`);
  assertError(await call("/places?q=z"), 400, "query_too_short");
});

test("v1.1 basket: unknown key is missing everywhere, max_stores caps the list", async () => {
  const items = [{ key: picked["coca cola"].key, qty: 1 }, { key: "p:2000000000", qty: 1 }];
  const r = await call("/basket", json({ items, ...ZAGREB, radius_km: 5, max_stores: 7 }));
  assert.equal(r.res.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.stores.length, 7);
  for (const s of r.body.stores) assert.ok(s.missing.some((m) => m.key === "p:2000000000" && m.name === null));
  assertError(await call("/basket", json({ items, ...ZAGREB, max_stores: 0 })), 400, "invalid_parameter");
  assertError(await call("/basket", json({ items: [{ key: "p:1", match: "maybe" }], ...ZAGREB })), 400, "invalid_match");
});

// Everyday shopping list: how many stores have it all, exact vs similar.
const EVERYDAY = [
  { kind: "eggs 10 M", q: "jaja", ok: (n) => /(^|\D)10(\D|$)/.test(n) && /\bM\b/i.test(n) },
  { kind: "white bread ~500 g", q: ["bijeli kruh", "kruh bijeli", "kruh"], ok: (n) => /bijel/i.test(n) && /(4\d\d|5\d\d|600)\s*g/i.test(n) },
  { kind: "fresh milk 3.2% 1 l", q: "mlijeko", ok: (n) => /3[,.]2/.test(n) && /svje/i.test(n) && /(^|\D)1\s*l\b|1000\s*ml/i.test(n) },
  { kind: "sugar 1 kg", q: "šećer", ok: (n) => /(^|\D)1\s*kg|1000\s*g/i.test(n) && !/sme|vanil|puder|kock|trsk/i.test(n) },
  { kind: "sunflower oil 1 l", q: "suncokretovo ulje", ok: (n) => /(^|\D)1\s*l\b|1000\s*ml/i.test(n) },
  { kind: "bananas per kg", q: ["banane", "banana"], ok: (n, x) => (x.per_kg || /kg/i.test(n)) && !/čok|cok|corny|bananko|sok|jogurt|smoothie|chips|sušen|susen/i.test(n) },
];

test("v1.1 basket: everyday list, exact vs similar", async () => {
  const chosen = [];
  for (const e of EVERYDAY) {
    const fits = [];
    for (const q of [e.q].flat()) {
      const r = await call("/search?" + qs({ q, limit: 50, ...ZAGREB, radius_km: 5 }));
      for (const x of r.body.results)
        if (e.ok(x.name, x) && x.min_price !== null && !fits.some((f) => f.key === x.key)) fits.push(x);
    }
    // Prefer products with a similar group; then the one sold in most nearby stores.
    const pool = (fits.some((x) => x.similar_group) ? fits.filter((x) => x.similar_group) : fits).slice(0, 8);
    let best = null;
    for (const c of pool) {
      const pr = await call(`/products/${encodeURIComponent(c.key)}/prices?` + qs({ ...ZAGREB, radius_km: 5 }));
      c.nearby = pr.body.prices.filter((x) => x.available).length;
      if (!best || c.nearby > best.nearby) best = c;
    }
    log(`${e.kind}: ${best ? `${best.key} "${best.name}" in ${best.nearby} stores, group ${best.similar_group ?? "none"} "${best.similar_group_label ?? ""}"` : "NOT FOUND"} (${fits.length} fitting results)`);
    if (best) chosen.push({ ...e, product: best });
  }
  assert.ok(chosen.length >= 4, `only ${chosen.length} of 6 everyday products found`);
  const body = (match) => ({ items: chosen.map((c) => ({ key: c.product.key, qty: 1, match })), ...ZAGREB, radius_km: 5, max_stores: 200 });
  const exact = await timed(`POST /basket everyday exact (${chosen.length} items)`, "/basket", json(body("exact")));
  const similar = await timed(`POST /basket everyday similar (${chosen.length} items)`, "/basket", json(body("similar")));
  for (const r of [exact, similar]) {
    assert.equal(r.res.status, 200, JSON.stringify(r.body));
    checkBasket(r.body, chosen);
  }
  const count = (r) => r.body.stores.filter((s) => s.complete).length;
  assert.equal(exact.body.stores.length, similar.body.stores.length);
  assert.ok(count(similar) >= count(exact), "similar should never complete fewer baskets");
  log(`EVERYDAY BASKET within 5 km (${exact.body.stores.length} stores): complete with "exact" ${count(exact)}, with "similar" ${count(similar)}`);
  const byChain = (r) => {
    const o = {};
    for (const s of r.body.stores) {
      const c = (o[s.store.chain] ??= { complete: 0, of: 0 });
      c.of++;
      if (s.complete) c.complete++;
    }
    return JSON.stringify(o);
  };
  log(`  exact per chain: ${byChain(exact)}`);
  log(`  similar per chain: ${byChain(similar)}`);
  // Which items keep stores incomplete with "similar", per chain (number of stores missing each).
  const kindOf = Object.fromEntries(chosen.map((c) => [c.product.key, c.kind]));
  const gaps = {};
  for (const s of similar.body.stores)
    for (const m of s.missing) {
      const c = (gaps[s.store.chain] ??= {});
      c[kindOf[m.key]] = (c[kindOf[m.key]] ?? 0) + 1;
    }
  log(`  similar, stores missing each item per chain: ${JSON.stringify(gaps)}`);
  for (const s of similar.body.stores.slice(0, 3)) {
    log(`  ${s.store.chain} ${s.store.address}: ${s.total} EUR, complete ${s.complete}`);
    for (const l of s.lines) log(`     ${l.used.substitute ? "SUBSTITUTE " : ""}${l.used.name} ${l.effective_price} EUR (${l.unit_price}/${l.unit_price_per})`);
  }
  for (const s of similar.body.stores) for (const l of s.lines) assert.equal(l.used.substitute, l.used.key !== l.key);
});

// ---------------------------------------------------------------- closest shop, packs, categories

const NEAR = { lat: 45.8131, lon: 15.9775, radius_km: 5 };

test("v1.3 closest shop of a chain: only that chain, nearest first, with a price", async () => {
  const egg = (await call("/search?" + qs({ q: "jaja", limit: 5, ...NEAR }))).body.results;
  log(`jaja: ${egg.map((x) => `${x.key} ${x.name} [${x.category}] ${x.chains}`).join(" | ")}`);
  const milk = (await call("/search?" + qs({ q: "trajno mlijeko", limit: 10, ...NEAR }))).body.results.find((x) => x.chains.includes("spar") || x.chains.includes("konzum"));
  assert.ok(milk, "no milk near Zagreb");
  const chain = milk.chains.includes("spar") ? "spar" : "konzum";
  const r = await call(`/products/${milk.key}/nearest?` + qs({ chain, lat: NEAR.lat, lon: NEAR.lon }));
  assert.equal(r.res.status, 200);
  assert.ok(r.body.stores.length > 0);
  let last = -1;
  for (const s of r.body.stores) {
    assert.equal(s.store.chain, chain);
    assert.ok(s.effective_price > 0);
    if (s.store.location_precision === "town") continue;
    assert.ok(s.store.distance_km >= last, "not nearest first");
    last = s.store.distance_km;
  }
  assert.equal((await call(`/products/${milk.key}/nearest?` + qs({ chain: "x'x", ...NEAR }))).res.status, 400);
});

test("v1.3 categories: list, products, sorting", async () => {
  const c = await call("/categories");
  assert.equal(c.res.status, 200);
  const codes = c.body.departments.flatMap((d) => d.categories.map((x) => x.code));
  for (const want of ["mlijeko", "kruh", "kava", "jaja"]) assert.ok(codes.includes(want), want);
  const r = await timed("GET /categories/mlijeko/products", "/categories/mlijeko/products?" + qs({ ...NEAR, limit: 10, sort: "unit" }));
  assert.equal(r.res.status, 200);
  assert.ok(r.body.products.length === 10 && r.body.total > 10);
  const prices = r.body.products.map((p) => p.unit_price).filter((x) => x != null);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  log(`mlijeko by unit price: ${r.body.products.slice(0, 5).map((p) => `${p.name} ${p.unit_price}`).join(" | ")}`);
  const eggs = await call("/categories/jaja/products?" + qs({ ...NEAR, limit: 10 }));
  log(`jaja: ${eggs.body.products.map((p) => p.name).join(" | ")}`);
  log(`jaja, by the numbers: ${eggs.body.total} ${eggs.body.products.map((p) => `${p.key} ${p.chains}`).join(" | ")}`);
  assert.ok(eggs.body.products.slice(0, 3).every((p) => /10\/1|6\/1|10 ?kom|razred|svj|uzgoj/i.test(p.name)), "real eggs first");
  assert.ok(!eggs.body.products.some((p) => /oslik|dekor|tubi|posud|vafel|igra[čc]|quark/i.test(p.name)), "only eggs among eggs");
  assert.equal((await call("/categories/nema-toga/products?" + qs(NEAR))).body.total, 0);
});

test("v1.3 packs and typing mistakes: noodles", async () => {
  const wrong = await call("/search?" + qs({ q: "pini mini", limit: 10, ...NEAR }));
  assert.equal(wrong.res.status, 200);
  log(`pini mini -> ${wrong.body.corrected}: ${wrong.body.results.slice(0, 5).map((x) => x.name).join(" | ")}`);
  assert.ok(wrong.body.results.some((x) => /fini.?mini/i.test(x.name)), "no Fini-Mini for 'pini mini'");
  const one = (await call("/search?" + qs({ q: "fini mini noodles", limit: 20, ...NEAR }))).body.results.find((x) => x.family && Number(x.quantity) <= 100);
  if (!one) return log("no single pack with a family in these chains");
  const p = await call(`/products/${one.key}/prices?` + qs(NEAR));
  log(`${one.name}: ${p.body.packs.map((x) => `${x.name} ${x.min_price} (${x.piece_price}/kom)`).join(" | ")}`);
  assert.ok(p.body.packs.length > 0);
});

test("v1.3 several products at once, own chains only", async () => {
  const keys = (await call("/search?" + qs({ q: "kava", limit: 3 }))).body.results.map((x) => x.key);
  const r = await call("/products?" + qs({ keys: keys.join(","), ...NEAR, chains: "konzum" }));
  assert.equal(r.res.status, 200);
  assert.equal(r.body.products.length, keys.length);
  for (const p of r.body.products) assert.ok(p.chains.every((c) => c === "konzum"));
});
