# Cijene web app (`web/`)

The phone-first web app people will use. It can be installed on the home screen (PWA), works on
weak signal with what it has already loaded, and the same code is the Android app (Capacitor).

## What it shows
- **Traži** (search): find a product by name, brand or barcode; Croatian letters optional.
- **Proizvod** (product): price in nearby stores, one row per chain and price, the cheapest on the yellow label, special
  vs regular price, an honest note when an "akcija" is not the lowest price of the last 30 days,
  and a price history chart (30, 90 or 365 days) with a spoken summary for screen readers.
- **Košarica** (basket): totals per nearby store. Only stores that have *everything* are ranked;
  stores missing items are listed separately with what they lack, never compared as equal.
- **Exact or similar** (contract v1.1): when a product has a similar group, adding it asks
  "Samo ovaj proizvod" or "Bilo koji sličan". With "similar", each store uses its cheapest
  similar product; the basket shows it per store with its name, pack size
  and price. A checkbox on each basket item ("Može i sličan proizvod") changes the choice later.
- **Photos** show with their credit on the product page ("Fotografija: …"). A product without one gets a drawn pack.
- **Akcije u blizini** (offers): discounts in nearby stores with the regular price beside them, and a
  warning when the product was cheaper within the last 30 days.
- **Barcode scanner** on the first screen: reads the code with the camera (`@zxing/browser`, loaded only
  when used), says what the camera is doing, buzzes and searches.
- **Two stores**: under the winner, what buying in two stores saves (shown from 10 %, adjustable), how much longer the trip
  is by car, bicycle or on foot, and what remains when one's time counts too. "Izračunaj stvarno vrijeme puta" asks for the real way.
- **Podijeli popis**: the shopping list as a link; the list is inside the link, nothing is stored online.
- **Karta** (map): nearby stores on an OpenStreetMap map; a dashed pin means the store's location
  is only known to the town. The same list sits under the map for screen readers.
- **Praćeni proizvodi** (followed): what got cheaper since following, a wished price, and "Javi mi kad pojeftini".
  The device itself checks the prices, with no account: in the Android app a small job of the phone
  (`android-java/`), in Chrome with the app on the home screen `public/price-alerts.js`. Other browsers show
  the news on the first screen. The rule is `src/lib/priceNews.ts`; the Java copy is tested with the same rows
  (`priceNews.cases.txt`).
- **Letci i gorivo**: the chains' own leaflets, whole and unchanged, shown from the chain's site with its dates and a link
  to the original; a plain link where the site cannot be shown. Below, the ministry's fuel price search.
- **Akcije koje dolaze**: offers that start in the next days; the basket, the product and the followed products say
  "Uskoro jeftinije" when one of theirs is among them.
- **Kretanje cijena**: how regular food prices moved, together, by department and by chain, and the biggest
  rises and falls. It says how it is counted and that it is no official inflation.
- **Cijene kroz godine**: food prices since May 2025 for any period, all of Croatia, the coast or inland, by department and
  chain, and how much dearer the coast is in July and August.
- **Razlike unutar lanca**: how many products of a chain cost differently in its shops, and the biggest differences.
- **Usporedi u cijeloj Hrvatskoj** (in the basket): the best shop of every chain in the whole country.
- **Potrošnja** and **Račun**: spending by month and year. A receipt is photographed or picked as an image and read on the
  device itself (`lib/readReceipt.ts`: Tesseract with Croatian letters, files copied to `ocr/` by `scripts/ocr-files.mjs`;
  the tax office's square code gives the exact amount and day). `lib/receipt.ts` understands the lines, `lib/checkReceipt.ts`
  compares each product with the chain's price list of that day. The picture is neither sent nor kept.
- **Moji podaci** (my data): the "data lives only on this device" note, Google sign-in (coming
  soon, button disabled), install button, where prices come from, and deleting local data.
- Every price shows its publication date; the footer always says "Podaci: Cijene.dev".

## Sample data or the real API
By default the app uses built-in **sample data** (real-looking products and Zagreb stores,
invented prices). A yellow strip on every screen says so. To use the real API, create
`web/.env.local`:

```
VITE_USE_MOCK=false
VITE_API_BASE_URL=https://<the API address>/api/v1
```

## Commands (run inside `web/`)
- `npm install`: download the building blocks (once).
- `npm run dev`: open the app on your computer at http://localhost:5173.
- `npm test`: run the automatic checks.
- `npm run build`: make the finished files in `web/dist/` (what gets published).
- `node scripts/make-icons.mjs`: redraw the app icons.
- `npm run build:android`, then `node scripts/android.mjs`: the Android project in `web/android/`, made anew each time.

GitHub runs the checks and the build on every push (`.github/workflows/test-web.yml`).

## How it is built
React + TypeScript + Vite, Tailwind CSS, Recharts (chart), MapLibre with OpenFreeMap tiles (map),
IndexedDB through `idb` (data on the device), `vite-plugin-pwa` (install and offline).

- `src/api/`: one typed client for `docs/API_CONTRACT.md` and the sample-data stand-in.
- `src/screens.test.tsx`: the screens tested by the names a screen reader reads.
- `src/lib/split.ts`, `share.ts`, `chains.ts`: two-store split, links, chain colours (tested).
- `src/lib/basket.ts`: shopping list and the basket ranking rule (tested).
- `src/storage/profileStore.ts`: the **device profile**. Lists and settings are stored per
  profile, so the later Google sign-in can either link this profile to the account or keep it
  separate and switch back after signing out, without changing how data is stored.
- Paths are relative and routes use `#/...`, so the same build runs on Cloudflare static hosting
  and inside the Capacitor Android wrapper.
- `screenshots/`: the screens at phone width (375 px), with sample data.
