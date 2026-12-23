-- Extra indexes the API needs to stay fast. Safe to run many times (IF NOT EXISTS).
-- schema.sql's primary keys start with group_id / store_id; the API also looks prices up
-- by product (item_id), e.g. "price range of this product in all chains" and price history.
-- Run once on Neon (SQL Editor) and after any rebuild of the tables; see api/README.md.

CREATE INDEX IF NOT EXISTS api_group_prices_item_idx      ON group_prices (item_id);
CREATE INDEX IF NOT EXISTS api_price_history_item_idx     ON price_history (item_id, valid_from);
CREATE INDEX IF NOT EXISTS api_store_exc_history_item_idx ON store_exception_history (item_id, valid_from);
CREATE INDEX IF NOT EXISTS api_stores_price_group_idx     ON stores (price_group_id);

ANALYZE group_prices, price_variants, price_range_history, price_history, store_exception_history, stores, chain_items;

-- intarray: fast "which of these stores has its own price?" (price_variants.store_ids & ids),
-- a sorted-array intersection in C instead of unpacking 10,000-product lists. Trusted
-- extension, so the database owner can add it (Neon supports it).
CREATE EXTENSION IF NOT EXISTS intarray;
