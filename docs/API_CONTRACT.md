# API contract v1 (agreed 26 Nov 2026), with v1.1 changes below

## v1.1 changes (26 Nov 2026, after the API and product matching)
These replace the matching parts of v1 below.
- **Product keys:** the main key is `p:<products.id>` (cross-chain product from `match_products.py`).
  `ean:<barcode>` and `item:<chain_items.id>` stay accepted as aliases and resolve to their product.
  A product's prices are all chain items linked to that product.
- **Similar-product groups:** key `g:<id>` for a group of similar products across chains (same kind,
  pack size within about 15%, compared per kg or litre; never mixing organic, lactose-free, diet or
  flavoured versions with normal ones).
- **Products carry** `image_url`, `thumb_url`, `image_credit` (null when no photo; credit must be shown),
  `similar_group` (`g:<id>` or null), `per_kg` (true for weighed goods).
- **Basket items** are `{ "key": "p:123", "qty": 2, "match": "exact" | "similar" }` (default `exact`).
  The app asks the user for each item which one they want. With `similar`, each store uses its cheapest
  product from the item's similar group by price per kg/litre, and the line says so:
  `{ "key": "p:123", "qty": 2, "match": "similar", "used": { "key": "p:456", "name": "...",
  "quantity": "10", "unit": "kom", "substitute": true }, "effective_price": 2.19, "line_total": 4.38 }`.
  An exact item, or a similar item whose product has no group, behaves as exact.
- **Basket request** also takes optional `max_stores` (default 30); the best store of every chain is always among them. A key that does not exist is listed
  as missing in every store instead of an error.
- **stores/near** also takes optional `chains=konzum,spar`.
- **products/{key}/prices** returns optional `similar`: a short list of similar products (labelled in the
  UI "sličan proizvod"), never mixed into the same-product list.
- **History** is approximate: per chain lowest/highest effective price from group prices and store
  exceptions; the UI says "približno". Each series carries `chain_name` as well as `chain`.
- **search** also takes optional `lat`, `lon`, `radius_km`; when given, `min_price`/`max_price` are for
  nearby stores only.
- **Unit prices** carry `unit_price_per`: `kg` | `l` | `kom` (piece) | null.
- **Basket** `missing` lists objects `{ "key": "...", "name": "..." }`, not bare keys.
- **Town lookup:** `GET /api/v1/places?q=zapr` returns `{ "places": [ { "name": "Zaprešić", "lat": .., "lon": .. } ] }`
  from the towns of known stores (city + zipcode, centre of their stores), so people can type any town
  that has a store.
- **Base price wording:** `anchor_price` is the "bazna cijena" required since 17 Nov 2026 (NN 132/2026):
  reference date 2 May 2025 for food, drinks, cosmetics and household goods, 10 Sep 2026 for other goods.
  The UI calls it "bazna cijena" and does not claim a specific date unless `anchor_price_date` is given.
  `best_price_30` is the lowest price in the last 30 days.

## v1.2 additions (22 Dec 2026)
- **search** also finds products by brand (`kras` finds brand "Kraš", even when the name leaves the brand
  out) and by barcode (8 to 14 digits, typed or scanned; returns that product or an empty list).
- **`GET /api/v1/offers?lat=..&lon=..&radius_km=3[&chains=konzum,spar][&limit=40]`** (limit at most 100):
  special offers in nearby stores, food first, then biggest discount first. Each product once, at the
  nearest store that lists it at exactly that price.
  `{ "offers": [ { ...product fields..., "regular_price": 2.49, "special_price": 1.74, "percent_off": 30,
  "weak": false, "store": { ...same fields as stores/near... } } ] }`
  `regular_price` is the price the chain publishes beside the offer; for chains that publish only the sale
  price (Konzum) it is the last price before the offer from our history, and products without one are left
  out. `weak` = the product was cheaper than this within the last 30 days.
- **history** ends a price group's line when no store uses the group any more.

## v1.3 additions (25 and 26 Dec 2026)
All of these are additions; the v1.2 app keeps working with this API.
- **Own chains and shops:** every request with a place also takes `chains=konzum,spar` and `stores=12,34`
  (only those shops, whatever their distance; the basket takes the same two fields in its body).
- **`GET /products/{key}/nearest?chain=spar&lat=..&lon=..[&limit=5]`**: the closest shops of one chain that
  sell the product, up to 150 km away, nearest first:
  `{ "stores": [ { "store": { ...stores/near fields... }, "price": .., "special_price": .., "effective_price": .. } ] }`.
- **`GET /products?keys=p:1,p:2&lat=..&lon=..&radius_km=3`**: up to 60 products with their best price nearby
  (followed products, recipes). Each carries `asked`, the key it was asked by.
- **`GET /categories`**: departments with their categories (`code`, `name`, number of products).
  **`GET /categories/{code}/products?lat=..&lon=..&radius_km=3[&sort=..][&offset=0][&limit=30]`**: products sold
  nearby, with `total` and `next` (the next offset, or null). Sorting: most chains first (default), price,
  unit price, discount.
- **Products carry** `category` (code or null), `family` (the same thing in other pack sizes) and `pack_count`
  (pieces in a multipack). `products/{key}/prices` also returns `packs` (the other sizes with their best price)
  and `elsewhere` (chains that sell it, but not nearby, with their price).
- **search:** when nothing matches, one typing mistake per word is corrected and the answer carries
  `corrected`: the words really searched. A word finds its own kind of goods first ("krumpir": potatoes
  before frozen fries), and other sizes of a product stand beside it.
- **offers** also takes `category=mlijeko`; offers of shops whose exact place is unknown come last.
- **Shops carry** `hours`: opening hours from OpenStreetMap (ODbL, the credit must be shown) or null.

The web app (`web/`) and the API (`api/`) both follow this contract.
Change it only together: whoever changes it updates this file in the same commit.

- Runs on Cloudflare Workers, base path `/api/v1`, JSON only, UTF-8.
- Reads PostgreSQL (Neon) through the `store_prices` view and the tables in `schema.sql`. Read-only.
- CORS: allow the web app's origin, `http://localhost:*`, `capacitor://localhost`, `https://localhost`.
- Errors: HTTP 4xx/5xx with `{"error": "<Croatian message>", "code": "<machine_code>"}`.
- Money is a JSON number in euros with 2 decimals. Dates are `YYYY-MM-DD`.
- **Effective price** = `special_price` if set, else `price`.
- **Product key**: `ean:<barcode>` when the product has a real barcode (same product across chains),
  otherwise `item:<chain_items.id>` (one chain only).
- Every price carries `price_date` (the day it was published, = `stores.last_seen`).
- Stores carry `location_precision`: `address` | `street` | `town` (approximate; the UI says so).
  Stores with no location are never returned by location searches.

## GET /api/v1/meta
```json
{ "latest_price_date": "2026-11-25",
  "data_credit": "Podaci: Cijene.dev",
  "chains": [ { "code": "konzum", "name": "Konzum", "stores": 573, "price_date": "2026-11-25" } ] }
```

## GET /api/v1/search?q=mlijeko&limit=20
Search ignores case and č/ć/š/ž/đ. Optional `chains=konzum,spar`.
```json
{ "results": [ { "key": "ean:3850104047019", "ean": "3850104047019", "name": "Dukat trajno mlijeko 2,8% m.m. 1 l",
  "brand": "Dukat", "quantity": "1", "unit": "l", "chains": ["konzum", "spar"], "image_url": null,
  "min_price": 1.29, "max_price": 1.49 } ] }
```

## GET /api/v1/stores/near?lat=45.81&lon=15.98&radius_km=3
`radius_km` default 3, max 30. Sorted by distance.
```json
{ "stores": [ { "id": 12, "chain": "konzum", "chain_name": "Konzum", "type": "super",
  "address": "Ilica 1", "city": "Zagreb", "lat": 45.81, "lon": 15.97, "distance_km": 0.42,
  "location_precision": "address", "price_date": "2026-11-25" } ] }
```

## GET /api/v1/products/{key}/prices?lat=..&lon=..&radius_km=3
Prices of one product in nearby stores, cheapest effective price first.
```json
{ "product": { "key": "...", "name": "...", "brand": "...", "quantity": "1", "unit": "l", "image_url": null },
  "prices": [ { "store": { "...same fields as stores/near..." },
    "price": 1.49, "special_price": 1.29, "effective_price": 1.29, "unit_price": 1.29,
    "anchor_price": 1.39, "best_price_30": 1.29, "sale_type": null, "available": true,
    "price_date": "2026-11-25" } ] }
```

## POST /api/v1/basket
Request:
```json
{ "items": [ { "key": "ean:3850104047019", "qty": 2 } ], "lat": 45.81, "lon": 15.98, "radius_km": 3 }
```
Response: one entry per nearby store. Complete stores (all items found) first, sorted by total; then
incomplete stores sorted by number missing, then total. Never rank an incomplete basket above a
complete one.
```json
{ "stores": [ { "store": { "...": "..." }, "total": 12.34, "complete": true, "missing": [],
    "lines": [ { "key": "...", "qty": 2, "effective_price": 1.29, "line_total": 2.58 } ] } ] }
```
At most 50 items per basket.

## GET /api/v1/products/{key}/history?days=90
Daily price per chain (lowest and highest effective price across that chain's stores), from
`price_history` and `price_range_history` (and `store_exception_history` for the days before 22 Dec 2026). `days` is 30, 90 or 365.
```json
{ "series": [ { "chain": "konzum", "points": [ { "date": "2026-11-01", "min": 1.29, "max": 1.49 } ] } ] }
```

## GET /api/v1/trends?days=90 (v1.4, 30 Dec 2026)
How regular food and drink prices moved, in percent since `from` (`days` is 30, 90 or 365; `from` is later when our
prices do not go back that far). Worked out daily by `price_trend.py`. Departments and chains come biggest rise first; a
chain whose prices we have for a shorter time carries its own `from`. `up` and `down`: at most 40 products each that
moved at least 5 % in 30 days in 3 or more chains (always 30 days, whatever `days` says).
```json
{ "from": "2026-11-24", "until": "2026-12-29", "change": 0.84,
  "points": [ { "date": "2026-11-24", "change": 0 } ],
  "departments": [ { "name": "Kruh i peciva", "change": 1.2 } ],
  "chains": [ { "chain": "spar", "chain_name": "Spar", "change": 0.9, "from": "2026-11-24" } ],
  "up": [ { "key": "p:123", "name": "...", "brand": "...", "quantity": "500", "unit": "g", "change": 12.5,
            "old_price": 1.99, "new_price": 2.24, "chains": 7 } ], "down": [] }
```

## v1.5 additions (31 Dec 2026)
- **GET /api/v1/leaflets**: `{ "chains": [ { "chain", "chain_name", "page", "readable", "checked", "leaflets": [ { "title",
  "valid_from", "valid_to", "url", "frame_url", "pictures": [], "cover" } ] } ] }`. Only current ones. `frame_url` is a viewer
  that may be shown inside the app, `pictures` are pages on the chain's own site; with neither, only `url` can be opened.
  `readable` false: the chain's site does not let us read it, so only `page` (its leaflet page) is known.
- **GET /api/v1/coming-offers**: offers that start in the next days, for chains that publish them as text (Kaufland).
  `{ "offers": [ { "key" (null: unknown product), "chain", "chain_name", "name", "size", "price", "now_price" (regular price
  today, or null), "valid_from", "valid_to", "food" } ] }`.
- **GET /api/v1/chain-differences?chain=konzum**: `chains`: per chain how many products (`products`) have different regular
  prices in its shops (`differ`). With `chain`, `products`: the biggest differences, each with `low` and `high`
  `{ "price", "shops", "address", "city" }`.
- **POST /api/v1/basket/country**: the body of `/basket` without a place. `{ "items", "stores_compared", "stores_complete",
  "chains": [ { "store", "total", "found", "same_total" } ] }`: the best shop of every chain in the whole country, shops
  with everything first.
- **POST /api/v1/travel**: `{ "mode": "car" | "bike" | "foot", "from": { "lat", "lon" }, "to": [ up to 10 places ] }` gives
  `minutes[a][b]` and `km[a][b]` between all places, `from` first. From the free OpenStreetMap routing of FOSSGIS, without
  traffic; `503 travel_unavailable` when it is busy (the app then keeps its own estimate).
- **GET /api/v1/price-index**: food prices on two days a month since May 2025. `{ "days": [...], "series": [ { "region":
  "all" | "coast" | "inland" | "gap", "kind": "all" | "department" | "chain", "name", "chain_name", "values": [...] } ] }`.
  `values` are sums of logarithms: the change between days i and j is `exp(values[j] - values[i]) - 1`; null before a
  chain's first day. Region `gap` is no sum: how much dearer the same product of the same chain was on the coast that day.

## Later (accounts phase, not in v1)
`/api/v1/me/...` for lists stored with a Google account.
