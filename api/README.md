# Cijene API (read-only prices)

This folder is the price API the web app talks to. It follows `docs/API_CONTRACT.md` and runs
as a Cloudflare Worker (a small program Cloudflare runs close to the user). It only reads the
database; it never changes it.

## What is here
- `src/index.ts`: the addresses (endpoints), CORS (which websites may call the API), errors.
- `src/queries.ts`: the database queries for each endpoint.
- `src/validate.ts`: checks of the parameters, with Croatian error messages.
- `src/db.ts`: the database connection.
- `sql/api_indexes.sql`: extra indexes that keep the API fast. Safe to run many times.
- `sql/readonly_role.sql`: gives the API's own database user read-only rights.
- `test/api.test.mjs`: tests of every endpoint, run on GitHub by `.github/workflows/test-api.yml`
  on a throw-away database filled from two real archive days.
- `test/fake_locations.sql`: invented store coordinates for that test database only.
- `wrangler.toml`: Cloudflare settings.

## Endpoints (base `/api/v1`, contract v1.2)
- `GET /meta`: latest price date, data credit, chains with store counts.
- `GET /offers?lat=&lon=&radius_km=3[&chains=&limit=40]`: special offers in nearby stores, food first,
  biggest discount first.
- `GET /search?q=mlijeko&limit=20&chains=konzum,spar[&lat=&lon=&radius_km=]`: products by name, brand or barcode;
  ignores capitals and č/ć/š/ž/đ. One result per shared product (`p:` key). With a location, the
  price range is for nearby stores only.
- `GET /stores/near?lat=&lon=&radius_km=3[&chains=]`: stores with a known location, nearest first.
- `GET /places?q=zag`: towns that have stores, with the centre of their stores.
- `GET /products/{key}/prices?lat=&lon=&radius_km=3`: one product in nearby stores, cheapest first,
  plus `similar`: up to 6 similar products sold nearby, cheapest per kg / litre / piece.
- `POST /basket`: total of a shopping list in each nearby store; complete baskets first. Each item
  is `exact` or `similar`; a similar item uses each store's cheapest product of its similar group.
- `GET /products/{key}/history?days=90`: daily lowest and highest price per chain (approximate).

Keys: `p:<products.id>` (main), `g:<similar_groups.id>` (basket only), and the older
`ean:<barcode>` and `item:<chain_items.id>`, which are turned into their `p:` product.

A "similar" substitute whose price per kg / litre / piece is below 40% of the usual price in its
group nearby is never used: that is almost always a price for one piece listed as a whole pack.

## Database choice (why Postgres.js + Hyperdrive)
The API uses the Postgres.js driver. On Cloudflare it connects through Hyperdrive, Cloudflare's
connection pool in front of Neon: it keeps connections to Frankfurt open, so a request does not
wait for a new secure login each time. In tests the same code talks to an ordinary PostgreSQL.
Neon's own serverless driver was not chosen because it cannot talk to an ordinary PostgreSQL in
tests without an extra proxy, and it would tie the API to Neon.

## One-time setup on Neon
Do these in the Neon console, in the SQL Editor, signed in as the database's owner role.
1. Run `sql/api_indexes.sql` (copy, paste, Run). It adds about 17 MB of indexes and the
   `intarray` extension (a standard PostgreSQL add-on the API needs to check quickly which
   products a store sells). Running it again later does no harm.
2. Run `sql/readonly_role.sql`. It creates the user `cijene_api` (with a throw-away password nobody sees), which can
   only read. Do not make this role on Neon's Roles page: a role made there cannot get the
   read-only and 5-second settings.
3. In the console go to Roles -> `cijene_api` -> Reset password, and keep that password in a
   safe place (not in GitHub, not in a chat).
4. The API's connection string is the usual one with `cijene_api` and its password instead of
   the owner role's. That string goes into Hyperdrive (next section), never into a file in GitHub.

## Publishing
The manual GitHub job "Publish app" publishes the API and the web app at one address. It
checks first that the daily import has prepared the database. By hand it would be:
1. `npx wrangler login`
2. `npx wrangler hyperdrive create cijene-db --connection-string="<cijene_api connection string>"`
3. Put the printed id into `wrangler.toml` (`[[hyperdrive]] id`), and the web app's address into
   `ALLOWED_ORIGINS`.
4. `npx wrangler deploy`

## Trying it on a computer
`npm install`, then `npm run check` (type check). Real-data tests run on GitHub (Actions ->
Test API).
