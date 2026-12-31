// Runs the API's own queries for a few products against the live database and prints how long each
// took, and PostgreSQL's plan for the slow ones. Reads only. Started by "Slow queries" (Actions).
import postgres from "postgres";
import * as q from "../../api/src/queries.ts";

const ids = (process.env.PRODUCTS || "95350,89625,98962").split(",").map(Number);
const place = { lat: 45.8131, lon: 15.9772, radiusKm: Number(process.env.RADIUS || 3), chains: null, stores: null };
const SLOW = Number(process.env.SLOW_MS || 700);
let last;
const sql = postgres(process.env.DATABASE_URL, {
  max: 1, fetch_types: false, connection: { default_transaction_read_only: "on", statement_timeout: 60000 },
  debug: (_c, text, params) => { if (!/^EXPLAIN|pg_stat/i.test(text)) last = { text, params }; },
});

console.log("tables: size, rows, dead, last analysed");
for (const r of await sql`SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) AS size, n_live_tup, n_dead_tup, n_mod_since_analyze,
    greatest(last_analyze, last_autoanalyze)::text AS analysed, greatest(last_vacuum, last_autovacuum)::text AS vacuumed
    FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 14`)
  console.log(" ", Object.values(r).join(" | "));

for (const pid of ids) {
  const [p] = await sql`SELECT name, similar_group_id AS gid, family_id FROM products WHERE id = ${pid}::int`;
  if (!p) { console.log(`\nno product ${pid}`); continue; }
  console.log(`\n== ${pid} ${p.name} (group ${p.gid}, family ${p.family_id})`);
  const parts = {
    product: () => q.product(sql, pid),
    prices: () => q.productPrices(sql, pid, place),
    similar: () => (p.gid === null ? [] : q.similarNearby(sql, pid, p.gid, place)),
    packs: () => q.packs(sql, pid, place),
    elsewhere: () => q.elsewhere(sql, pid, ["konzum"]),
    history: () => q.history(sql, pid, 90),
  };
  for (const [name, run] of Object.entries(parts)) {
    const t = performance.now();
    let out;
    try { out = await run(); } catch (e) { console.log(`  ${name}: ERROR ${e.code} ${e.message}`); continue; }
    const ms = Math.round(performance.now() - t);
    console.log(`  ${name}: ${ms} ms${Array.isArray(out) ? `, ${out.length} rows` : ""}`);
    if (ms < SLOW || !last) continue;
    const { text, params } = last;
    for (const r of await sql.unsafe("EXPLAIN (ANALYZE, BUFFERS) " + text, params, { prepare: true })) console.log("      " + r["QUERY PLAN"]);
  }
}
await sql.end();
