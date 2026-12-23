# Cijene

A mobile-first web app (in Croatian) that shows which nearby supermarket in Croatia has the cheapest basket. It uses the daily price lists that the chains must publish by law.

- **Search** by name, brand or barcode, with the price in every nearby store.
- **Basket**: the total in each nearby store. Stores that miss an item are listed separately, never compared as equal.
- **Exact or similar**: each item can stay exactly the same product or use the cheapest similar one.
- **Special offers nearby**, price history, map, and a barcode scanner.
- Every price shows the day it was published.

Price data: [Cijene.dev](https://cijene.dev) daily archives. Product photos: Open Food Facts contributors, CC BY-SA. Store coordinates and map: OpenStreetMap contributors. This project is not connected with the supermarket chains.

## How it works

| Part | Where |
|---|---|
| Daily import (Python) | `import_cijene.py`, `match_products.py`, `geocode_stores.py`, `product_photos.py`, run by `.github/workflows/daily-import.yml` |
| Database | PostgreSQL with PostGIS, `schema.sql` |
| API | `api/`, a Cloudflare Worker (TypeScript); see `docs/API_CONTRACT.md` |
| Web app | `web/`, React and Vite, installable on a phone |

Stores that share prices are stored as one price group. Only prices that differ from the group are kept separately, with the list of stores that have them, so millions of store prices fit in a small database.

## Tests

- `python -m unittest discover -s tests` (no database needed)
- `npm test` in `web/`
- Three longer checks on real price archives and a throw-away database are started by hand under Actions: Test import, Test products, Test API.

## Settings for the jobs

Under Settings, Secrets and variables, Actions:

- Secret `DATABASE_URL`: the direct PostgreSQL address (not the pooled one).
- Secret `CLOUDFLARE_API_TOKEN`: made from the template "Edit Cloudflare Workers". Only for "Publish app".
- Optional variables: `CHAINS` (comma-separated chain folders), `CITIES`, `GEOCODER_USER_AGENT`.

GitHub switches a daily job off after 60 days without any activity in a public repository. It can be switched on again under Actions.
