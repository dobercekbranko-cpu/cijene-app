// Cijene read-only price API (docs/API_CONTRACT.md), as a Cloudflare Worker.

import { Hono, type Context } from "hono";
import { connect, type Env, type Sql } from "./db";
import * as q from "./queries";
import * as v from "./validate";
import { ApiError } from "./validate";
import { travel, travelRequest } from "./travel";

type App = { Bindings: Env; Variables: { db: () => Sql } };

const app = new Hono<App>();

// ---------------------------------------------------------------- CORS

const FIXED_ORIGINS = ["capacitor://localhost", "https://localhost"];

export function originAllowed(origin: string, env: Env): boolean {
  if (FIXED_ORIGINS.includes(origin)) return true;
  if (/^http:\/\/localhost(:\d{1,5})?$/.test(origin)) return true;
  const extra = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return extra.includes(origin);
}

app.use("*", async (c, next) => {
  const origin = c.req.header("Origin");
  const allowed = origin && originAllowed(origin, c.env ?? {});
  if (c.req.method === "OPTIONS") {
    const h: Record<string, string> = { Vary: "Origin" };
    if (allowed) {
      h["Access-Control-Allow-Origin"] = origin!;
      h["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
      h["Access-Control-Allow-Headers"] = "Content-Type";
      h["Access-Control-Max-Age"] = "86400";
    }
    return new Response(null, { status: 204, headers: h });
  }
  await next();
  c.res.headers.append("Vary", "Origin");
  if (allowed) c.res.headers.set("Access-Control-Allow-Origin", origin!);
});

// ---------------------------------------------------------------- database per request

app.use("/api/v1/*", async (c, next) => {
  // Connect only when an endpoint actually needs the database (not for bad parameters).
  let sql: Sql | undefined;
  c.set("db", () => (sql ??= connect(c.env ?? {})));
  try {
    await next();
  } finally {
    if (sql) {
      const closing = sql.end({ timeout: 1 });
      try {
        c.executionCtx.waitUntil(closing);
      } catch {
        await closing; // not on Workers (e.g. Node): just wait
      }
    }
  }
});

const db = (c: Context<App>): Sql => c.get("db")();

const ok = (c: Context<App>, body: unknown, cacheSeconds = 300) => {
  c.header("Cache-Control", `public, max-age=${cacheSeconds}`);
  return c.json(body);
};

/** lat, lon, radius_km and the person's own choice of chains or shops. */
const placeOf = (c: Context<App>) =>
  v.place(c.req.query("lat"), c.req.query("lon"), c.req.query("radius_km"), { chains: c.req.query("chains"), stores: c.req.query("stores") });

// ---------------------------------------------------------------- endpoints

app.get("/api/v1/meta", async (c) => ok(c, await q.meta(db(c))));

app.get("/api/v1/search", async (c) => {
  const words = v.searchWords(c.req.query("q"));
  const limit = v.limit(c.req.query("limit"), 20, 50);
  const chains = v.chains(c.req.query("chains"));
  const place = v.optionalPlace(c.req.query("lat"), c.req.query("lon"), c.req.query("radius_km"), { chains: c.req.query("chains"), stores: c.req.query("stores") });
  return ok(c, await q.search(db(c), words, chains, limit, place));
});

app.get("/api/v1/stores/near", async (c) => {
  const p = placeOf(c);
  const chains = v.chains(c.req.query("chains"));
  return ok(c, { stores: await q.storesNear(db(c), p, chains) });
});

app.get("/api/v1/places", async (c) => {
  const text = v.placeQuery(c.req.query("q"));
  return ok(c, await q.places(db(c), text), 3600);
});

app.get("/api/v1/offers", async (c) => {
  const p = placeOf(c);
  const chains = v.chains(c.req.query("chains"));
  const limit = v.limit(c.req.query("limit"), 40, 100);
  return ok(c, await q.offers(db(c), p, chains, limit, v.category(c.req.query("category"))));
});

app.get("/api/v1/categories", async (c) => ok(c, await q.categories(db(c)), 3600));

app.get("/api/v1/categories/:code/products", async (c) => {
  const p = placeOf(c);
  const code = v.category(c.req.param("code"))!;
  const sort = v.sort(c.req.query("sort"));
  return ok(c, await q.browse(db(c), code, p, sort, v.offset(c.req.query("offset")), v.limit(c.req.query("limit"), 30, 50)));
});

const notFound = () => new ApiError(404, "product_not_found", "Proizvod nije pronađen.");

// Several products at their best nearby price (followed products).
app.get("/api/v1/products", async (c) => {
  const p = placeOf(c);
  const keys = v.productKeys(c.req.query("keys"));
  const sql = db(c);
  const found = (await q.resolve(sql, keys)).filter((r) => r.pid !== null);
  const products = await q.atBest(sql, found.map((r) => r.pid!), p);
  const asked = new Map(found.map((r) => [`p:${r.pid}`, r.key.key]));
  return ok(c, { products: products.map((x) => ({ ...x, asked: asked.get(x.key) ?? x.key })) });
});

app.get("/api/v1/products/:key/nearest", async (c) => {
  const key = v.productKey(c.req.param("key"), false);
  const p = placeOf(c);
  const chain = v.chain(c.req.query("chain"));
  const sql = db(c);
  const [r] = await q.resolve(sql, [key]);
  if (r.pid === null) throw notFound();
  return ok(c, { stores: await q.nearest(sql, r.pid, chain, p, v.limit(c.req.query("limit"), 5, 20)) });
});

app.get("/api/v1/products/:key/prices", async (c) => {
  const key = v.productKey(c.req.param("key"), false);
  const p = placeOf(c);
  const sql = db(c);
  const [r] = await q.resolve(sql, [key]);
  if (r.pid === null) throw notFound();
  const [product, prices, similar, packs] = await Promise.all([
    q.product(sql, r.pid),
    q.productPrices(sql, r.pid, p),
    r.gid !== null ? q.similarNearby(sql, r.pid, r.gid, p) : Promise.resolve([]),
    q.packs(sql, r.pid, p),
  ]);
  if (!product) throw notFound();
  const elsewhere = await q.elsewhere(sql, r.pid, [...new Set(prices.map((x) => x.store.chain))]);
  return ok(c, { product, prices, similar, packs, elsewhere });
});

app.get("/api/v1/products/:key/history", async (c) => {
  const key = v.productKey(c.req.param("key"), false);
  const days = v.historyDays(c.req.query("days"));
  const sql = db(c);
  const [r] = await q.resolve(sql, [key]);
  if (r.pid === null) throw notFound();
  return ok(c, await q.history(sql, r.pid, days), 3600);
});

// How food prices move: together, by department and by chain, and the biggest rises and falls.
app.get("/api/v1/trends", async (c) => ok(c, await q.trends(db(c), v.historyDays(c.req.query("days"))), 3600));

// How much one chain's prices differ between its own shops.
app.get("/api/v1/chain-differences", async (c) => ok(c, await q.chainSpread(db(c), v.chains(c.req.query("chain"))?.[0] ?? null), 3600));

// Food prices since May 2025, in all of Croatia, on the coast and inland.
app.get("/api/v1/price-index", async (c) => ok(c, await q.priceIndex(db(c)), 3600));

// Special offers that start in the next days.
app.get("/api/v1/coming-offers", async (c) => ok(c, await q.comingOffers(db(c)), 3600));

// The chains' current leaflets, shown from the chains' own sites.
app.get("/api/v1/leaflets", async (c) => ok(c, await q.leaflets(db(c)), 3600));

const MAX_BODY_BYTES = 32 * 1024;

async function jsonBody(c: Context<App>): Promise<unknown> {
  const text = await c.req.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiError(413, "body_too_large", "Zahtjev je prevelik.");
  c.header("Cache-Control", "no-store");
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json", "Tijelo zahtjeva mora biti ispravan JSON.");
  }
}
const basketRequest = async (c: Context<App>) => v.basket(await jsonBody(c));

app.post("/api/v1/basket", async (c) => {
  const req = await basketRequest(c);
  return c.json(await q.basket(db(c), req.items, req.place, req.maxStores));
});

// Real travel times between the person and a few shops (needs no database).
app.post("/api/v1/travel", async (c) => {
  const { mode, points } = travelRequest(await jsonBody(c));
  return c.json(await travel(mode, points));
});

// The same basket in every shop of the country: the best shop of each chain.
app.post("/api/v1/basket/country", async (c) => {
  const req = await basketRequest(c);
  return c.json(await q.basketCountry(db(c), req.items, req.place));
});

// ---------------------------------------------------------------- errors

app.notFound((c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ error: "Nepostojeća adresa API-ja.", code: "not_found" }, 404);
});

app.onError((err, c) => {
  c.header("Cache-Control", "no-store");
  if (err instanceof ApiError) return c.json({ error: err.message, code: err.code }, err.status);
  console.error("API error:", err);
  const code = (err as any)?.code;
  if (typeof code === "string" && /^(ECONN|ENOTFOUND|ETIMEDOUT|CONNECT_TIMEOUT|CONNECTION_)/.test(code))
    return c.json({ error: "Baza podataka trenutno nije dostupna. Pokušajte ponovno.", code: "database_unavailable" }, 503);
  return c.json(
    { error: "Došlo je do greške na poslužitelju. Pokušajte ponovno za nekoliko trenutaka.", code: "internal_error" },
    500,
  );
});

export default app;
