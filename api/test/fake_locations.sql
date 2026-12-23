-- TEST DATABASE ONLY. Never run this on Neon.
-- The test database is filled from a real archive, but geocoding every store would take
-- hours of polite OpenStreetMap requests. So Zagreb stores get invented coordinates spread
-- over about 12 x 11 km around the city centre (45.8131, 15.9775), with a mix of
-- precisions, and about 1 in 20 stays without a location (must never be returned).
-- Prices, products and store lists stay real.
UPDATE stores
SET location = ST_SetSRID(ST_MakePoint(
        15.9775 + (hashtext(id::text || 'x') % 1000) / 1000.0 * 0.08,
        45.8131 + (hashtext(id::text || 'y') % 1000) / 1000.0 * 0.05), 4326)::geography,
    geocode_level = (ARRAY['address', 'address', 'address', 'street', 'town'])[1 + abs(hashtext(id::text || 'p')) % 5]
WHERE city ILIKE 'zagreb%' AND abs(hashtext(id::text || 'n')) % 20 <> 0;

UPDATE stores SET geocode_level = 'none'
WHERE city ILIKE 'zagreb%' AND location IS NULL;

SELECT chain_code, geocode_level, count(*) FROM stores
WHERE city ILIKE 'zagreb%' GROUP BY 1, 2 ORDER BY 1, 2;
