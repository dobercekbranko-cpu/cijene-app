-- Croatian supermarket price comparison: database schema (PostgreSQL + PostGIS)
-- Safe to run many times (everything is IF NOT EXISTS / OR REPLACE).
--
-- Space-saving design (version 2, 24 Nov 2026), based on the real archive of 23 Nov 2026:
-- stores of one chain mostly charge the same price (Kaufland, Spar, Lidl: 97-99% of store
-- prices match the chain's usual price; Konzum has 3 main price groups by store type).
--   * price_groups     stores that share one price list; worked out by the importer each day
--   * group_prices     ONE price per product per group
--   * price_variants   the store prices that differ from their group: one row per product and
--                      price, with the list of stores that have it (since 22 Dec 2026)
--   * stores.listed    which products each store actually lists (small stores list far fewer):
--                      one bit per product of the chain, at place chain_items.pos
-- The view store_prices puts these back together into "price of product X in store Y".

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS chains (
  code text PRIMARY KEY,                 -- archive folder name, e.g. 'konzum', 'kaufland'
  name text NOT NULL
);

CREATE TABLE IF NOT EXISTS price_groups (
  id          serial PRIMARY KEY,
  chain_code  text NOT NULL REFERENCES chains(code),
  label       text,                      -- e.g. 'konzum group 2: 350 stores, mostly mali'
  store_count int,                       -- 0 = no store uses the group any more
  updated     date                       -- last load; for an empty group the day it became empty
);

CREATE TABLE IF NOT EXISTS stores (
  id             serial PRIMARY KEY,
  chain_code     text NOT NULL REFERENCES chains(code),
  store_code     text NOT NULL,          -- the chain's own store id
  type           text,                   -- e.g. 'mali', 'super', 'hipermarket'
  address        text,
  city           text,
  zipcode        text,
  location       geography(Point, 4326), -- filled in by geocode_stores.py
  geocode_tried  date,                   -- so failed lookups are not repeated daily
  geocode_level  text,                   -- how exact location is: address / street / town / none (not found)
  price_group_id int REFERENCES price_groups(id),
  listed         bytea,                  -- bit chain_items.pos is 1 = the store lists the product
  sold_out       bytea,                  -- the same for listed products out of stock; NULL = none
  last_seen      date,                   -- last archive the store appeared in
  UNIQUE (chain_code, store_code)
);
-- Added 26 Nov 2026 for databases created before the column existed.
ALTER TABLE stores ADD COLUMN IF NOT EXISTS geocode_level text;
-- Since 23 Dec 2026 the lists are bits (listed, sold_out). Before that they were arrays of
-- product ids, item_ids and unavailable_ids: 4 bytes per product and store, written anew every
-- day; with all food chains 180 MB, and as much again for each day's changes.
ALTER TABLE stores ADD COLUMN IF NOT EXISTS listed bytea;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS sold_out bytea;
-- Stores found by the first geocoder (exact address search) count as address-level.
UPDATE stores SET geocode_level = 'address' WHERE location IS NOT NULL AND geocode_level IS NULL;
-- Opening hours from OpenStreetMap, written by osm_shops.py (since 25 Dec 2026).
ALTER TABLE stores ADD COLUMN IF NOT EXISTS hours text;       -- as written there: 'Mo-Sa 07:00-21:00; Su off'
ALTER TABLE stores ADD COLUMN IF NOT EXISTS hours_seen date;  -- the day they were last read there
CREATE INDEX IF NOT EXISTS stores_location_gix ON stores USING gist (location);

CREATE TABLE IF NOT EXISTS chain_items (
  id          serial PRIMARY KEY,
  chain_code  text NOT NULL REFERENCES chains(code),
  item_code   text NOT NULL,             -- the chain's own product id
  ean         text,                      -- real barcode only; NULL when the chain has none
  name        text NOT NULL,
  search_name text NOT NULL,             -- lowercase, without diacritics
  brand       text,
  category    text,
  unit        text,
  quantity    text,
  pos         int,                       -- 0, 1, 2... within the chain; never reused (stores.listed)
  UNIQUE (chain_code, item_code)
);
ALTER TABLE chain_items ADD COLUMN IF NOT EXISTS pos int;
UPDATE chain_items c SET pos = n.pos
FROM (SELECT id, coalesce(max(pos) OVER (PARTITION BY chain_code), -1)
                 + row_number() OVER (PARTITION BY chain_code, pos IS NULL ORDER BY id) AS pos, pos IS NULL AS missing
      FROM chain_items) n
WHERE c.id = n.id AND n.missing;

-- Is the product at this place on the list? (length() does not unpack the list)
CREATE OR REPLACE FUNCTION on_list(list bytea, pos int) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT CASE WHEN pos < length(list) * 8 THEN get_bit(list, pos) = 1 ELSE false END $$;

-- Lists of the older kind become bits once; every list is compared before it counts.
DO $$
DECLARE wrong bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'item_ids') THEN
    ALTER TABLE stores ADD COLUMN IF NOT EXISTS unavailable_ids int[];
    CREATE FUNCTION pg_temp.to_bits(ids int[]) RETURNS bytea LANGUAGE sql STABLE AS
    $f$ SELECT decode(string_agg(lpad(to_hex(coalesce(b.v, 0)), 2, '0'), '' ORDER BY i.n), 'hex')
        FROM (SELECT ci.pos / 8 AS n, sum(1 << (ci.pos % 8))::int AS v
              FROM unnest(ids) AS u(id) JOIN chain_items ci ON ci.id = u.id GROUP BY 1) b
        RIGHT JOIN generate_series(0, (SELECT max(ci.pos) / 8 FROM unnest(ids) AS u(id)
                                       JOIN chain_items ci ON ci.id = u.id)) AS i(n) ON i.n = b.n $f$;
    CREATE TEMP TABLE turned ON COMMIT DROP AS
      SELECT id FROM stores WHERE item_ids IS NOT NULL AND listed IS NULL;
    UPDATE stores s SET listed = pg_temp.to_bits(s.item_ids),
                        sold_out = pg_temp.to_bits(nullif(s.unavailable_ids, '{}'))
    FROM turned t WHERE t.id = s.id;
    SELECT count(*) INTO wrong
    FROM (SELECT s.id, s.item_ids, coalesce(s.unavailable_ids, '{}') AS gone,
                 s.listed || ''::bytea AS l, s.sold_out || ''::bytea AS o
          FROM stores s JOIN turned t ON t.id = s.id OFFSET 0) s
    WHERE bit_count(s.l) <> cardinality(s.item_ids) OR coalesce(bit_count(s.o), 0) <> cardinality(s.gone)
       OR EXISTS (SELECT 1 FROM unnest(s.item_ids) AS u(id) JOIN chain_items c ON c.id = u.id WHERE NOT on_list(s.l, c.pos))
       OR EXISTS (SELECT 1 FROM unnest(s.gone) AS u(id) JOIN chain_items c ON c.id = u.id WHERE on_list(s.o, c.pos) IS NOT TRUE);
    IF wrong > 0 THEN
      RAISE EXCEPTION 'product lists: % stores differ after turning them into bits, nothing changed', wrong;
    END IF;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS chain_items_ean_idx ON chain_items (ean);
CREATE INDEX IF NOT EXISTS chain_items_search_gix ON chain_items USING gin (search_name gin_trgm_ops);
-- Search by brand ("kras" finds brand "Kraš"): same expression as in api/src/queries.ts.
CREATE INDEX IF NOT EXISTS chain_items_brand_gix ON chain_items
  USING gin ((translate(lower(brand), 'čćšžđ', 'ccszd')) gin_trgm_ops);

-- The usual price of a product in a price group.
CREATE TABLE IF NOT EXISTS group_prices (
  group_id          int NOT NULL REFERENCES price_groups(id),
  item_id           int NOT NULL REFERENCES chain_items(id),
  price             numeric(10,2) NOT NULL,
  unit_price        numeric(10,2),
  special_price     numeric(10,2),        -- discounted price, if any
  anchor_price      numeric(10,2),        -- "bazna cijena" (base price) since 17 Nov 2026
  anchor_price_date date,
  best_price_30     numeric(10,2),        -- lowest price in the last 30 days
  sale_type         text,                 -- e.g. 'akcija', as the chain names it
  PRIMARY KEY (group_id, item_id)
);

-- Store prices that differ from their group. One row per product and price, with the sorted
-- list of the stores that have it: a store price then takes 4 bytes instead of a 116-byte row
-- of its own (Plodine and Studenac have over a million each). When a store is on a row, ALL
-- the row's columns are the store's own values. Out of stock: stores.sold_out.
CREATE TABLE IF NOT EXISTS price_variants (
  item_id           int NOT NULL REFERENCES chain_items(id),
  store_ids         int[] NOT NULL,
  price             numeric(10,2) NOT NULL,
  unit_price        numeric(10,2),
  special_price     numeric(10,2),
  anchor_price      numeric(10,2),
  anchor_price_date date,
  best_price_30     numeric(10,2),
  sale_type         text
);

-- Until 22 Dec 2026 store_exceptions was a table with one row per store and product. Its rows
-- move to price_variants once; it is only dropped when every price reads back the same.
DO $$
DECLARE wrong bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass('store_exceptions') AND relkind = 'r') THEN
    IF EXISTS (SELECT 1 FROM price_variants) THEN
      RAISE EXCEPTION 'price_variants already has rows, store_exceptions is left alone';
    END IF;
    INSERT INTO price_variants
      SELECT item_id, array_agg(store_id ORDER BY store_id), price, unit_price, special_price,
             anchor_price, anchor_price_date, best_price_30, sale_type
      FROM store_exceptions
      GROUP BY item_id, price, unit_price, special_price, anchor_price, anchor_price_date,
               best_price_30, sale_type;
    SELECT count(*) INTO wrong FROM (
      (SELECT store_id, item_id, price, unit_price, special_price, anchor_price,
              anchor_price_date, best_price_30, sale_type FROM store_exceptions
       EXCEPT ALL
       SELECT u.id, item_id, price, unit_price, special_price, anchor_price,
              anchor_price_date, best_price_30, sale_type
       FROM price_variants v, unnest(v.store_ids) AS u(id))
      UNION ALL
      (SELECT u.id, item_id, price, unit_price, special_price, anchor_price,
              anchor_price_date, best_price_30, sale_type
       FROM price_variants v, unnest(v.store_ids) AS u(id)
       EXCEPT ALL
       SELECT store_id, item_id, price, unit_price, special_price, anchor_price,
              anchor_price_date, best_price_30, sale_type FROM store_exceptions)) d;
    IF wrong > 0 THEN
      RAISE EXCEPTION 'moving store_exceptions: % prices differ, nothing changed', wrong;
    END IF;
    DROP VIEW IF EXISTS store_prices;
    DROP TABLE store_exceptions;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS price_variants_item_idx ON price_variants (item_id);

-- The same prices, one row per store, for queries that look up a store and a product.
CREATE OR REPLACE VIEW store_exceptions AS
SELECT u.store_id, v.item_id, v.price, v.unit_price, v.special_price, v.anchor_price,
       v.anchor_price_date, v.best_price_30, v.sale_type, NULL::boolean AS available
FROM price_variants v CROSS JOIN LATERAL unnest(v.store_ids) AS u(store_id);

-- One row only when a group's price changes.
CREATE TABLE IF NOT EXISTS price_history (
  group_id      int NOT NULL REFERENCES price_groups(id),
  item_id       int NOT NULL REFERENCES chain_items(id),
  valid_from    date NOT NULL,
  price         numeric(10,2),           -- empty = from this day the group no longer lists the product
  special_price numeric(10,2),
  PRIMARY KEY (group_id, item_id, valid_from)
);
ALTER TABLE price_history ALTER COLUMN price DROP NOT NULL;  -- was NOT NULL until 22 Dec 2026

-- Lowest and highest price of a product in a chain, on days when single stores went below or
-- above all price groups of the chain. One row only when it changes; empty prices = from this
-- day the groups' own prices (price_history) are the lowest and highest again.
CREATE TABLE IF NOT EXISTS price_range_history (
  item_id    int NOT NULL REFERENCES chain_items(id),
  valid_from date NOT NULL,
  low        numeric(10,2),
  high       numeric(10,2),
  PRIMARY KEY (item_id, valid_from)
);
ALTER TABLE chains ADD COLUMN IF NOT EXISTS ranges_since date;  -- first day in price_range_history

-- Store prices up to chains.ranges_since; nothing is added any more since 22 Dec 2026
-- (one row per store price would not fit the free database with all chains).
-- One row when a store's exception started or changed; price NULL = back to the group price.
CREATE TABLE IF NOT EXISTS store_exception_history (
  store_id      int NOT NULL REFERENCES stores(id),
  item_id       int NOT NULL REFERENCES chain_items(id),
  valid_from    date NOT NULL,
  price         numeric(10,2),
  special_price numeric(10,2),
  available     boolean,
  PRIMARY KEY (store_id, item_id, valid_from)
);

-- Price of each product in each store, put back together.
-- Filter it by store_id (e.g. stores near the user) to keep it fast.
CREATE OR REPLACE VIEW store_prices AS
SELECT s.id AS store_id,
       g.item_id,
       CASE WHEN e.store_id IS NULL THEN g.price             ELSE e.price             END AS price,
       CASE WHEN e.store_id IS NULL THEN g.unit_price        ELSE e.unit_price        END AS unit_price,
       CASE WHEN e.store_id IS NULL THEN g.special_price     ELSE e.special_price     END AS special_price,
       CASE WHEN e.store_id IS NULL THEN g.anchor_price      ELSE e.anchor_price      END AS anchor_price,
       CASE WHEN e.store_id IS NULL THEN g.anchor_price_date ELSE e.anchor_price_date END AS anchor_price_date,
       CASE WHEN e.store_id IS NULL THEN g.best_price_30     ELSE e.best_price_30     END AS best_price_30,
       CASE WHEN e.store_id IS NULL THEN g.sale_type         ELSE e.sale_type         END AS sale_type,
       NOT coalesce(on_list(s.sold_out, ci.pos), false) AS available,
       e.store_id IS NOT NULL AS is_exception,
       s.last_seen AS price_date
FROM stores s
JOIN group_prices g ON g.group_id = s.price_group_id
JOIN chain_items ci ON ci.id = g.item_id
LEFT JOIN store_exceptions e ON e.store_id = s.id AND e.item_id = g.item_id
WHERE on_list(s.listed, ci.pos);

-- ================================================================ Products (added 26 Nov 2026)
-- One shared product list across chains, filled by match_products.py after each import.
-- chain_items stays as the importer writes it; match_products.py only sets the three
-- columns product_id, match_hash and match_method.
--   * products                same real barcode = same product; items without a barcode are
--                             matched by name + brand + size (auto only above a measured score)
--   * similar_groups          "any similar product" for a shopping-list item (rule of
--                             26 Nov 2026): same kind, pack size within about 15%, compared per
--                             kg or litre, never mixing organic / lactose-free / diet / flavoured
--                             versions with normal ones; only groups spanning 2+ chains. API key g:<id>
--   * product_match_review    borderline proposals, decided with `match_products.py review`
--   * product_photos          one photo per product and source (product_photos.py)

CREATE TABLE IF NOT EXISTS similar_groups (
  id              serial PRIMARY KEY,           -- stable: kept when the groups are rebuilt
  label           text NOT NULL,                -- kind words and size, e.g. 'mlijeko 3.2% 1000 ml'
  size_amount     numeric(12,3),                -- the seed product's pack size (members within 15%)
  size_unit       text,                         -- 'g', 'ml', 'kom'; NULL with sold_by_weight
  sold_by_weight  boolean NOT NULL DEFAULT false,
  seed_product_id int,                          -- the product the others were compared with
  created         date NOT NULL DEFAULT current_date
);

CREATE TABLE IF NOT EXISTS products (
  id             serial PRIMARY KEY,
  gtin           text UNIQUE,                -- normalised barcode (13 digits, or 14); NULL = no shared barcode
  name           text NOT NULL,              -- display name, taken from one of its chain items
  norm_name      text,                       -- name words without brand, size, diacritics
  brand          text,
  size_amount    numeric(12,3),              -- whole pack, in size_unit
  size_unit      text,                       -- 'g', 'ml' or 'kom'
  sold_by_weight boolean NOT NULL DEFAULT false,  -- priced per kg: compare unit_price per kg
  private_label  boolean NOT NULL DEFAULT false,  -- a chain's own brand
  own_chain      text,                       -- whose own brand
  category       text,
  similar_group_id int REFERENCES similar_groups(id) ON DELETE SET NULL,
  created        date NOT NULL DEFAULT current_date
);
-- What all chains' names together say (match_products.py, store_catalog):
ALTER TABLE products ADD COLUMN IF NOT EXISTS cat smallint;        -- catalog.CATEGORIES
ALTER TABLE products ADD COLUMN IF NOT EXISTS family_id int;       -- same thing in other pack sizes; NULL = none
ALTER TABLE products ADD COLUMN IF NOT EXISTS pack_count smallint; -- 5 for 5x75 g; NULL = not a multipack
ALTER TABLE products ADD COLUMN IF NOT EXISTS chains_n smallint;   -- how many chains list it
CREATE INDEX IF NOT EXISTS products_cat_idx ON products (cat, chains_n DESC) WHERE cat IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_family_idx ON products (family_id) WHERE family_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS categories (  -- catalog.CATEGORIES; products = how many are in it now
  id smallint PRIMARY KEY, department text NOT NULL, code text NOT NULL UNIQUE, name text NOT NULL, products int NOT NULL DEFAULT 0
);
-- How prices move (price_trend.py): the change since the day before, as a logarithm, so that days
-- can be added up. kind = all / department / chain; name = the department or the chain's code.
CREATE TABLE IF NOT EXISTS price_trend (
  day date NOT NULL, kind text NOT NULL, name text NOT NULL, change float8 NOT NULL, PRIMARY KEY (kind, name, day)
);
-- The products whose regular price rose or fell the most in the last month.
CREATE TABLE IF NOT EXISTS price_movers (
  product_id int PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  change float8 NOT NULL, old_price numeric(10,2) NOT NULL, new_price numeric(10,2) NOT NULL, chains int NOT NULL
);
-- Food prices since May 2025, two days a month (price_index.py): the change (ln) since the sample day
-- before. region: all / coast / inland, or gap = how much dearer the coast is than inland that day.
CREATE TABLE IF NOT EXISTS price_index (
  day date NOT NULL, region text NOT NULL, kind text NOT NULL, name text NOT NULL, change float8 NOT NULL,
  PRIMARY KEY (region, kind, name, day)
);
-- What price_index.py read so far, packed by it (chain '' = the days and shops read): a few MB.
CREATE TABLE IF NOT EXISTS price_index_memory (
  chain text NOT NULL, region text NOT NULL, data bytea NOT NULL, PRIMARY KEY (chain, region)
);
-- How much one chain's regular prices differ between its shops (chain_spread.py), and where the most.
CREATE TABLE IF NOT EXISTS chain_spread (
  chain_code text PRIMARY KEY REFERENCES chains(code), shops int NOT NULL, products int NOT NULL, differ int NOT NULL, day date
);
CREATE TABLE IF NOT EXISTS chain_spread_products (
  chain_code text NOT NULL REFERENCES chains(code), product_id int NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  low numeric(10,2) NOT NULL, high numeric(10,2) NOT NULL, low_store int NOT NULL, high_store int NOT NULL,
  low_shops int NOT NULL, high_shops int NOT NULL, shops int NOT NULL, PRIMARY KEY (chain_code, product_id)
);
-- The chains' current leaflets (leaflets.py): addresses only, shown from the chains' own sites.
-- valid_from NULL = the chain names only the month. frame_url: a viewer that may be shown in the app;
-- pictures: all pages; neither = only a link. A leaflet goes when it has ended.
CREATE TABLE IF NOT EXISTS leaflets (
  chain_code text NOT NULL REFERENCES chains(code), url text NOT NULL, title text NOT NULL,
  valid_from date, valid_to date NOT NULL, frame_url text, pictures text[], cover text,
  PRIMARY KEY (chain_code, url)
);
-- Special offers that start in the next days (leaflets.py), from chains that publish them as text.
CREATE TABLE IF NOT EXISTS coming_offers (
  chain_code text NOT NULL REFERENCES chains(code), code text NOT NULL, ean text, name text NOT NULL, size text,
  price numeric(10,2) NOT NULL, valid_from date NOT NULL, valid_to date NOT NULL,
  product_id int REFERENCES products(id) ON DELETE SET NULL, now_price numeric(10,2), PRIMARY KEY (chain_code, code, valid_from)
);
-- Where each chain has its leaflets, and how the last reading went: ok / none / refused / error.
CREATE TABLE IF NOT EXISTS leaflet_pages (
  chain_code text PRIMARY KEY REFERENCES chains(code), page text NOT NULL, state text NOT NULL, checked date NOT NULL
);
-- Words that product names use, with how many chain items use them: for finding the word that a
-- mistyped one was meant to be ("pini" -> "fini").
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;
CREATE TABLE IF NOT EXISTS search_words (word text PRIMARY KEY, n int NOT NULL);
CREATE INDEX IF NOT EXISTS products_similar_idx ON products (similar_group_id) WHERE similar_group_id IS NOT NULL;

ALTER TABLE chain_items ADD COLUMN IF NOT EXISTS product_id int REFERENCES products(id);
ALTER TABLE chain_items ADD COLUMN IF NOT EXISTS match_hash int;     -- item fields when last matched
ALTER TABLE chain_items ADD COLUMN IF NOT EXISTS match_method text;  -- ean / name / review / new
CREATE INDEX IF NOT EXISTS chain_items_product_idx ON chain_items (product_id);

CREATE TABLE IF NOT EXISTS product_match_review (
  id                serial PRIMARY KEY,
  kind              text NOT NULL,           -- 'same' (identical product) or 'similar' (similar group)
  item_id           int NOT NULL REFERENCES chain_items(id) ON DELETE CASCADE,
  candidate_item_id int NOT NULL REFERENCES chain_items(id) ON DELETE CASCADE,
  score             real NOT NULL,
  reason            text,                    -- warnings, e.g. 'brand unknown, size unknown'
  status            text NOT NULL DEFAULT 'open',  -- open / accepted / rejected
  created           date NOT NULL DEFAULT current_date,
  decided           date,
  UNIQUE (kind, item_id, candidate_item_id)
);

-- Photos. source: 'openfoodfacts' and its sister lists; later e.g. 'manufacturer'
-- (see product_photos.py). image_url NULL = looked up, nothing found.
-- source 'blocked' + removed = removed on request: no source may add a photo again.
CREATE TABLE IF NOT EXISTS product_photos (
  id             serial PRIMARY KEY,
  product_id     int NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  gtin           text,                       -- barcode used for the lookup
  source         text NOT NULL,
  image_url      text,
  thumb_url      text,
  source_page    text,                       -- page showing the photo, its authors and licence
  licence        text,
  removed        boolean NOT NULL DEFAULT false,
  removed_reason text,
  removed_on     date,
  checked        date NOT NULL DEFAULT current_date,
  UNIQUE (product_id, source)
);

-- The photo the app shows: best source first, never a removed one.
CREATE OR REPLACE VIEW product_image AS
-- No DISTINCT ON: PostgreSQL would then sort every photo again for each product it shows.
SELECT f.product_id, f.image_url, f.thumb_url, f.source, f.source_page, f.licence
FROM product_photos f
WHERE f.image_url IS NOT NULL AND NOT f.removed
  AND NOT EXISTS (SELECT 1 FROM product_photos b
                  WHERE b.product_id = f.product_id
                    AND (b.source = 'blocked'
                         OR b.image_url IS NOT NULL AND NOT b.removed
                            AND (CASE b.source WHEN 'manufacturer' THEN 0 WHEN 'openfoodfacts' THEN 1 ELSE 2 END, b.id)
                              < (CASE f.source WHEN 'manufacturer' THEN 0 WHEN 'openfoodfacts' THEN 1 ELSE 2 END, f.id)));
