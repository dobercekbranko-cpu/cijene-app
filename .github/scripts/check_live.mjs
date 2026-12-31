// Asks the published app for what its screens need and stops with an error if an answer is
// missing or wrong. Usage: node check_live.mjs https://address
const base = process.argv[2] + "/api/v1";
const near = "lat=45.8131&lon=15.9775&radius_km=5";
const problems = [];

async function ask(name, path, good, init) {
  const t0 = Date.now();
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(base + path, init);
      const body = await res.json();
      const note = res.ok ? good(body) : null;
      if (note) {
        console.log(`${name}: ${note} (${Date.now() - t0} ms)`);
        return body;
      }
      if (attempt === 2) problems.push(`${name}: HTTP ${res.status} ${JSON.stringify(body).slice(0, 300)}`);
    } catch (e) {
      if (attempt === 2) problems.push(`${name}: ${e.message}`);
    }
    if (attempt === 2) return null;
    await new Promise((r) => setTimeout(r, 5000));   // the database may be waking up
  }
}

const meta = await ask("dates and chains", "/meta", (b) =>
  b.chains?.length && `prices of ${b.latest_price_date}, ${b.chains.map((c) => `${c.name} ${c.stores}`).join(", ")}`);
const oldest = new Date(Date.now() - 4 * 86400e3).toISOString().slice(0, 10);
if (meta && meta.latest_price_date < oldest) problems.push(`the newest prices are of ${meta.latest_price_date}`);

const items = [];
let product;
for (const q of ["mlijeko", "kruh", "jaja"]) {
  const r = await ask(`search ${q}`, `/search?q=${q}&limit=5&${near}`, (b) => b.results?.length && `first is ${b.results[0].name}`);
  product ??= r?.results[0].key;
  if (r) items.push({ key: r.results[0].similar_group ?? r.results[0].key, qty: 1 });
}
// Words that thousands of products have, the slowest searches there are.
for (const q of ["sir", "sok", "voda", "vino", "riba", "ulje", "coko", "kava"]) await ask(`common word ${q}`, `/search?q=${q}&limit=20&${near}`, (b) => b.results?.length && `${b.results.length} found`);
await ask("shops nearby", `/stores/near?${near}`, (b) => b.stores?.length && `${b.stores.length}`);
if (items.length) {
  const key = encodeURIComponent(product);
  await ask("product prices", `/products/${key}/prices?${near}`, (b) => {
    const p = b.prices ?? b.stores;
    return p?.length && `${p.length} shops, cheapest ${JSON.stringify(p[0].price)} EUR`;
  });
  // A product with similar ones beside it asks the most of the database.
  const like = (await ask("search nutella", `/search?q=nutella&limit=20&${near}`, (b) => b.results?.length && `${b.results.length} found`))?.results.find((x) => x.similar_group);
  if (like) await ask("product with similar ones", `/products/${encodeURIComponent(like.key)}/prices?${near}`, (b) =>
    b.prices && b.similar && `${b.prices.length} shops, ${b.similar.length} similar`);
  await ask("price chart", `/products/${key}/history?days=30`, (b) => b.series?.length && `${b.series.length} chains`);
  await ask("basket", "/basket", (b) => b.stores?.length && b.stores[0].total > 0 &&
    `${b.stores.length} shops, first ${b.stores[0].store.chain_name} ${b.stores[0].total} EUR, ` +
    `everything in ${b.stores.filter((s) => s.complete).length}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ items, lat: 45.8131, lon: 15.9775, radius_km: 5 }),
  });
}
await ask("special offers", `/offers?${near}`, (b) => {
  const o = b.offers ?? b.results;
  return o?.length && `${o.length}: ${o.map((x) => x.product?.name ?? x.name).join(" | ")}`;
});

const page = await fetch(process.argv[2] + "/");
console.log(`web app: HTTP ${page.status}`);
if (!page.ok) problems.push(`web app: HTTP ${page.status}`);
for (const p of problems) console.log(`::error::${p}`);
process.exit(problems.length ? 1 : 0);
