import { useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatDateLong, formatEur, formatSize, plural, sizeNote, unitPriceText } from '../lib/format'
import { ChainName, ErrorNote, PageTitle, PriceFigure, ShelfTag, Spinner } from '../components/bits'
import { AddButton } from '../components/AddButton'
import { useAddToBasket } from '../components/AddToBasket'
import { ProductPicture } from '../components/ProductPhoto'
import { Cheaper } from '../components/PriceAlerts'
import { Categories } from '../components/Categories'
import { perPiece } from '../components/PackList'
import { ScanDialog, canScan } from '../components/ScanDialog'
import { mergeLoose } from '../lib/mergeLoose'
import { pickOffers } from '../lib/pickOffers'
import type { SearchResponse, SearchResult } from '../api'

const SUGGESTIONS = ['mlijeko', 'kava', 'jaja', 'kruh', 'ulje', 'čokolada', 'voda', 'brašno']

/** The most results one search brings. */
const LIMIT = 50

/** An answer with the words it belongs to: while the next search runs, the old rows stay on the screen. */
type Answer = SearchResponse & { query: string }

export default function Home() {
  const { api, data, setSettings } = useApp()
  const near = useNear()
  const recent = data?.settings.recent ?? []
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('q') ?? '')
  const [query, setQuery] = useState(text)
  const inputId = useId()
  const [scan, setScan] = useState(false)
  const [tries, setTries] = useState(0)
  const retry = () => setTries((n) => n + 1)
  const box = useRef<HTMLInputElement>(null)

  // When the address changes from outside (Back button, a link), follow it.
  const urlQ = params.get('q') ?? ''
  useEffect(() => {
    if (urlQ !== query) {
      setText(urlQ)
      setQuery(urlQ)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlQ])

  function searchFor(q: string) {
    setQuery(q)
    setParams(q ? { q } : {}, { replace: true })
  }

  // Wait a moment after typing before searching, and keep the query in the address so Back works.
  // Nothing waits once the address is right: a late change would pull the person back from a product.
  const typed = text.trim()
  useEffect(() => {
    if (typed === urlQ) return
    const t = setTimeout(() => searchFor(typed), 280)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, urlQ])

  const results = useAsync(
    query.length >= 2 ? (s) => api.search(query, { limit: LIMIT, near: near ?? undefined }, s).then((r) => ({ ...r, query })) : null,
    [query, near?.id, tries],
  )

  const searching = query.length >= 2

  // A search that found something and stayed on the screen for a while is worth keeping.
  const found = results.status === 'done' && results.value.query === query && results.value.results.length > 0
  useEffect(() => {
    if (!found || query.length < 3 || /^\d+$/.test(query)) return
    const t = setTimeout(() => setSettings((s) => ({ recent: [query, ...(s.recent ?? []).filter((r) => r !== query && !query.startsWith(r))].slice(0, 8) })), 2000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found, query])

  return (
    <div className="flex flex-col gap-6">
      <div>
        <PageTitle>Što kupujete?</PageTitle>
        <form role="search" className="mt-3" onSubmit={(e) => {
            e.preventDefault()
            searchFor(typed)
            box.current?.blur() // puts the phone's keyboard away, so the results can be seen
          }}>
          <label htmlFor={inputId} className="sr-only">
            Traži proizvod
          </label>
          <div className="flex items-stretch rounded-lg border-2 border-ink bg-card focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-sea">
            <input
              id={inputId}
              ref={box}
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Naziv ili barkod"
              className="in-row min-h-14 w-full min-w-0 rounded-lg bg-transparent px-4 text-lg placeholder:text-ink-soft"
            />
            {canScan() && (
              <button
                type="button"
                onClick={() => setScan(true)}
                aria-label="Skeniraj barkod kamerom"
                className="grid w-16 shrink-0 place-items-center border-l border-line text-sea hover:bg-sea-wash"
              >
                <BarcodeIcon />
              </button>
            )}
          </div>
        </form>
        {!searching && (
          <ul aria-label={recent.length ? 'Zadnje pretrage i često traženo' : 'Često se traži'} className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {[...recent, ...SUGGESTIONS.filter((s) => !recent.includes(s))].slice(0, 12).map((s) => (
              <li key={s} className="shrink-0">
                <button type="button" onClick={() => setText(s)} className="min-h-11 rounded-lg border border-line bg-card px-3.5 font-semibold hover:border-sea hover:text-sea">
                  {s}
                </button>
              </li>
            ))}
            {recent.length > 0 && (
              <li className="shrink-0">
                <button type="button" onClick={() => setSettings({ recent: [] })} className="min-h-11 px-2 font-semibold text-sea underline underline-offset-4">
                  Obriši zadnje pretrage
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
      <ScanDialog
        open={scan}
        onClose={() => setScan(false)}
        onCode={(code) => {
          setScan(false)
          setText(code)
        }}
      />

      {searching ? (
        <Results state={results} query={query} onRetry={retry} />
      ) : (
        <>
          <Cheaper />
          <OfferShelf tries={tries} onRetry={retry} />
          <Categories tries={tries} />
          <Nearby tries={tries} />
        </>
      )}
    </div>
  )
}

/** The best offers nearby, standing on one shelf that slides sideways. */
function OfferShelf({ tries, onRetry }: { tries: number; onRetry: () => void }) {
  const { api } = useApp()
  const near = useNear()
  const state = useAsync(near ? (s) => api.offers({ ...near, limit: 100 }, s) : null, [near?.id, tries])
  // The one place on the first screen that says the prices cannot be reached; the parts below just wait.
  if (state.status === 'error') return <ErrorNote message={state.message} onRetry={onRetry} />
  if (state.status === 'done' && state.value.offers.length === 0) return null
  const offers = state.status === 'done' ? pickOffers(state.value.offers) : null
  return (
    <section aria-labelledby="shelf-h">
      <div className="mb-2 flex items-end justify-between gap-3">
        <h2 id="shelf-h" className="h-part">
          Na akciji u blizini
        </h2>
        <Link to="/akcije" className="flex min-h-11 items-end pb-0.5 font-semibold text-sea underline underline-offset-4">
          Sve akcije
        </Link>
      </div>
      {offers ? (
        <ul className="shelf">
          {offers.map((o) => (
            <li key={o.key}>
              <Link to={`/proizvod/${encodeURIComponent(o.key)}`} className="flex h-full flex-col focus-visible:-outline-offset-4">
                <span aria-hidden="true" className="flex h-32 items-end justify-center px-3 pt-4">
                  <ProductPicture p={o} className="h-28 w-24" />
                </span>
                <span aria-hidden="true" className="rail block" />
                <span className="flex flex-1 flex-col items-start px-3 pb-3">
                  <span className="order-2 mt-2 line-clamp-3 font-semibold leading-tight">{o.name}</span>
                  <ShelfTag amount={o.special_price} size="sm" className="order-1 -mt-1.5" />
                  <span className="order-3 mt-1 text-sm text-ink-soft">
                    prije <span className="num">{formatEur(o.regular_price)}</span>
                  </span>
                  <span className="order-4 mt-auto pt-1 text-sm">
                    <ChainName code={o.store.chain} name={o.store.chain_name} />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        // An empty shelf of the same height, so nothing jumps when the offers arrive.
        <div role="status" className="band-list">
          <span className="sr-only">Tražim akcije…</span>
          <div aria-hidden="true" className="h-32" />
          <div aria-hidden="true" className="rail" />
          <div aria-hidden="true" className="h-40" />
        </div>
      )}
    </section>
  )
}

function Nearby({ tries }: { tries: number }) {
  const { api, meta } = useApp()
  const near = useNear()
  const stores = useAsync(near ? (s) => api.storesNear(near, s) : null, [near?.id, tries])
  if (stores.status !== 'done') return null
  const n = stores.value.stores.length
  const chains = new Set(stores.value.stores.map((s) => s.chain)).size
  return (
    <section aria-labelledby="near-h">
      <h2 id="near-h" className="h-part">
        {near?.stores ? `${n} ${plural(n, 'odabrana trgovina', 'odabrane trgovine', 'odabranih trgovina')}` : `${n} ${plural(n, 'trgovina', 'trgovine', 'trgovina')} u blizini`}
      </h2>
      <p className="mt-1.5 text-ink-soft">
        {n > 0 ? (
          <>
            Uspoređujemo službene cijene {chains} {plural(chains, 'lanca', 'lanca', 'lanaca')}{near?.stores ? '' : ` u krugu od ${near?.radius_km} km`}
            {meta ? <>, objavljene {formatDateLong(meta.latest_price_date)}</> : '.'}{' '}
            <Link to="/karta" className="font-semibold text-sea underline underline-offset-4">
              Pogledajte kartu
            </Link>
          </>
        ) : (
          'Povećajte udaljenost pritiskom na lokaciju na vrhu ekrana.'
        )}
      </p>
    </section>
  )
}

function BarcodeIcon() {
  return (
    <svg aria-hidden="true" width="30" height="24" viewBox="0 0 30 24" fill="currentColor">
      <path d="M2 2h2v20H2zM6 2h1.5v20H6zM10 2h3v20h-3zM15 2h1.5v20H15zM19 2h2v20h-2zM23 2h1.5v20H23zM26.5 2H28v20h-1.5z" />
    </svg>
  )
}

function Results({ state, query: typed, onRetry }: { state: ReturnType<typeof useAsync<Answer>>; query: string; onRetry: () => void }) {
  const add = useAddToBasket()
  if (state.status === 'loading' || state.status === 'idle') return <Spinner label="Tražim…" />
  if (state.status === 'error') return <ErrorNote message={state.message} onRetry={onRetry} />
  const query = state.value.query
  const old = query !== typed
  const results = mergeLoose(state.value.results)
  const list = results.filter((r) => r.min_price != null)
  const elsewhere = results.filter((r) => r.min_price == null)
  return (
    <section aria-labelledby="res-h" aria-busy={old} className={old ? 'opacity-60' : ''}>
      <h2 id="res-h" className="h-part mb-2" aria-live="polite">
        {list.length === 0 ? elsewhere.length ? 'Ništa u vašem krugu' : `Nema proizvoda za „${query}”` : state.value.results.length >= LIMIT ? `Prvih ${list.length} ${plural(list.length, 'proizvod', 'proizvoda', 'proizvoda')} u blizini` : `${list.length} ${plural(list.length, 'proizvod', 'proizvoda', 'proizvoda')} u blizini`}
      </h2>
      {state.value.corrected && (
        <p className="-mt-1 mb-2 text-ink-soft">
          Za „{query}” nema ničega. Prikazujemo rezultate za <strong className="text-ink">„{state.value.corrected}”</strong>.
        </p>
      )}
      {list.length === 0 && elsewhere.length === 0 && (
        <p className="text-ink-soft">{/^\d{8,14}$/.test(query) ? 'Taj barkod nije u cjenicima lanaca koje pratimo. Pokušajte nazivom proizvoda.' : 'Pokušajte kraćim nazivom ili samo markom, npr. „Dukat”, ili povećajte udaljenost pritiskom na lokaciju na vrhu ekrana.'}</p>
      )}
      {list.length === 0 && elsewhere.length > 0 && <p className="text-ink-soft">Povećajte udaljenost pritiskom na lokaciju na vrhu ekrana.</p>}
      {list.length > 0 && (
        <ul className="band-list">
          {list.map((r) => (
            <ResultRow key={r.key} r={r} onAdd={add.request} />
          ))}
        </ul>
      )}
      {elsewhere.length > 0 && (
        <>
          <h3 className="h-part mb-2 mt-6 !text-[1.4rem]">Nema ih u vašem krugu</h3>
          <ul className="band-list">
            {elsewhere.slice(0, 15).map((r) => (
              <ResultRow key={r.key} r={r} onAdd={add.request} />
            ))}
          </ul>
        </>
      )}
      {add.message && (
        <p role="alert" className="mt-2 text-miss">
          {add.message}
        </p>
      )}
      {add.dialog}
    </section>
  )
}

function ResultRow({ r, onAdd }: { r: SearchResult; onAdd: ReturnType<typeof useAddToBasket>['request'] }) {
  const size = formatSize(r.quantity, r.unit)
  return (
    <li className="on-shelf flex items-end gap-2 pr-4">
      <Link to={`/proizvod/${encodeURIComponent(r.key)}`} className="flex min-w-0 flex-1 items-end gap-3 pl-4 pt-3 hover:text-sea focus-visible:-outline-offset-4">
        <ProductPicture p={r} className="h-[4.75rem] w-14" />
        <span className="flex min-w-0 flex-1 flex-col pb-2.5">
          <span className="font-semibold leading-tight">
            {r.name}
            <span className="font-normal text-ink-soft">{sizeNote(r.name, size)}</span>
          </span>
          {r.min_price != null ? (
            <span className="mt-1 flex items-end gap-2">
              <PriceFigure amount={r.min_price} className="text-[1.9rem]" />
              <span className="pb-1 text-sm leading-tight text-ink-soft">
                {r.max_price != null && r.max_price > r.min_price && (
                  <>
                    do <span className="num">{formatEur(r.max_price)}</span>,{' '}
                  </>
                )}
                {r.chains.length} {plural(r.chains.length, 'lanac', 'lanca', 'lanaca')}
              </span>
            </span>
          ) : (
            <span className="mt-1 text-sm text-ink-soft">
              {r.chains.length} {plural(r.chains.length, 'lanac', 'lanca', 'lanaca')}, dalje od vas
            </span>
          )}
          {perPiece(r.min_price, r.pack_count) ? (
            <span className="num text-sm font-semibold">
              Pakiranje od {r.pack_count} kom, {perPiece(r.min_price, r.pack_count)}
            </span>
          ) : (
            unitPriceText(r.min_price, r.quantity, r.unit) && <span className="num text-sm text-ink-soft">{unitPriceText(r.min_price, r.quantity, r.unit)}</span>
          )}
        </span>
      </Link>
      <AddButton
        productKey={r.key}
        name={r.name}
        onAdd={() => onAdd({ key: r.key, name: r.name, size, group: r.similar_group ?? null, groupLabel: r.similar_group_label })}
        className="mb-3"
      />
    </li>
  )
}
