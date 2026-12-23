import { useEffect, useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatSize, plural } from '../lib/format'
import { ErrorNote, PageTitle, Price, Spinner } from '../components/bits'
import { LocalDataNotice } from '../components/LocalDataNotice'
import { useAddToBasket } from '../components/AddToBasket'
import { ProductPhoto } from '../components/ProductPhoto'
import { ScanDialog, canScan } from '../components/ScanDialog'
import type { SearchResult } from '../api'

const SUGGESTIONS = ['mlijeko', 'kava', 'jaja', 'kruh', 'ulje', 'čokolada', 'voda', 'brašno']

export default function Home() {
  const { api } = useApp()
  const near = useNear()
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(params.get('q') ?? '')
  const [query, setQuery] = useState(text)
  const inputId = useId()
  const [scan, setScan] = useState(false)

  // When the address changes from outside (Back button, a link), follow it.
  const urlQ = params.get('q') ?? ''
  useEffect(() => {
    if (urlQ !== query) {
      setText(urlQ)
      setQuery(urlQ)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlQ])

  // Wait a moment after typing before searching, and keep the query in the address so Back works.
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(text.trim())
      setParams(text.trim() ? { q: text.trim() } : {}, { replace: true })
    }, 280)
    return () => clearTimeout(t)
  }, [text, setParams])

  const results = useAsync(
    query.length >= 2 ? (s) => api.search(query, { limit: 30, near: near ?? undefined }, s) : null,
    [query, near?.lat, near?.lon, near?.radius_km],
  )
  const stores = useAsync(near ? (s) => api.storesNear(near, s) : null, [near?.lat, near?.lon, near?.radius_km])

  return (
    <div className="flex flex-col gap-5">
      <div>
        <PageTitle>Što kupujete?</PageTitle>
        <p className="mt-1 text-ink-soft">
          Usporedite službene cijene u trgovinama
          {stores.status === 'done' ? (
            <>
              {' '}
              oko vas:{' '}
              <Link to="/karta" className="font-semibold text-sea underline underline-offset-4">
                {stores.value.stores.length} {plural(stores.value.stores.length, 'trgovina', 'trgovine', 'trgovina')} u krugu od {near?.radius_km} km
              </Link>
              .
            </>
          ) : (
            ' oko vas.'
          )}
        </p>
      </div>

      <form role="search" onSubmit={(e) => (e.preventDefault(), setQuery(text.trim()))}>
        <label htmlFor={inputId} className="sr-only">
          Traži proizvod
        </label>
        <div className="relative">
          <svg aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-soft" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="11" cy="11" r="6.5" />
            <path d="m20 20-4.2-4.2" />
          </svg>
          <input
            id={inputId}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="npr. mlijeko ili Vegeta"
            className="min-h-14 w-full rounded-2xl border-2 border-ink bg-card pl-12 pr-4 text-lg shadow-[0_3px_0_var(--color-ink)] placeholder:text-ink-soft/80"
          />
        </div>
        <p className="mt-2 text-sm text-ink-soft">Naziv, marka ili barkod. Kvačice nisu obavezne.</p>
        {canScan() && (
          <button
            type="button"
            onClick={() => setScan(true)}
            className="mt-2 min-h-12 w-full rounded-xl border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash"
          >
            Skeniraj barkod kamerom
          </button>
        )}
      </form>
      <ScanDialog
        open={scan}
        onClose={() => setScan(false)}
        onCode={(code) => {
          setScan(false)
          setText(code)
        }}
      />

      {query.length < 2 && (
        <section aria-labelledby="sug-h">
          <h2 id="sug-h" className="mb-2 text-lg font-bold">
            Često se traži
          </h2>
          <ul className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => setText(s)}
                  className="min-h-11 rounded-full border border-line bg-card px-4 font-medium hover:border-sea hover:text-sea"
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {query.length < 2 && (
        <Link
          to="/akcije"
          className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 font-semibold hover:border-sea hover:text-sea"
        >
          Akcije u trgovinama u blizini
          <span aria-hidden="true" className="text-sea">›</span>
        </Link>
      )}

      {query.length >= 2 && <Results state={results} query={query} />}

      <LocalDataNotice />
    </div>
  )
}

function Results({ state, query }: { state: ReturnType<typeof useAsync<{ results: SearchResult[] }>>; query: string }) {
  const add = useAddToBasket()
  if (state.status === 'loading' || state.status === 'idle') return <Spinner label="Tražim…" />
  if (state.status === 'error') return <ErrorNote message={state.message} />
  const list = state.value.results
  return (
    <section aria-labelledby="res-h">
      <h2 id="res-h" className="mb-2 text-lg font-bold" aria-live="polite">
        {list.length === 0 ? `Nema proizvoda za „${query}”` : `${list.length} ${plural(list.length, 'proizvod', 'proizvoda', 'proizvoda')}`}
      </h2>
      {list.length === 0 && (
        <p className="text-ink-soft">{/^\d{8,14}$/.test(query) ? 'Taj barkod nije u cjenicima lanaca koje pratimo. Pokušajte nazivom proizvoda.' : 'Pokušajte kraćim nazivom ili samo markom, npr. „Dukat”, ili povećajte udaljenost pritiskom na lokaciju na vrhu ekrana.'}</p>
      )}
      {list.length > 0 && <p className="mb-2 text-sm text-ink-soft">Cijene u trgovinama u vašem krugu.</p>}
      <ul className="flex flex-col gap-2">
        {list.map((r) => (
          <ResultRow key={r.key} r={r} onAdd={add.request} />
        ))}
      </ul>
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
  const { data } = useApp()
  const size = formatSize(r.quantity, r.unit)
  const inList = data?.list.items.find((i) => i.key === r.key)
  return (
    <li className="flex items-stretch overflow-hidden rounded-xl border border-line bg-card">
      <Link to={`/proizvod/${encodeURIComponent(r.key)}`} className="flex min-h-16 flex-1 items-center gap-3 py-3 pl-3 pr-2 hover:bg-sea-wash/50">
        <ProductPhoto src={r.thumb_url ?? r.image_url} credit={r.image_credit} size="sm" />
        <span className="flex min-w-0 flex-col">
          <span className="font-semibold leading-snug">{r.name}</span>
          <span className="mt-0.5 text-sm text-ink-soft">
            {r.min_price === r.max_price ? (
              <>
                <Price amount={r.min_price} className="text-ink" /> u svim trgovinama
              </>
            ) : (
              <>
                od <Price amount={r.min_price} className="text-ink" /> do <Price amount={r.max_price} />
              </>
            )}
            {', '}
            {r.chains.length} {plural(r.chains.length, 'lanac', 'lanca', 'lanaca')}
          </span>
          {r.similar_group && <span className="text-sm text-sea">Ima sličnih proizvoda</span>}
        </span>
      </Link>
      <button
        type="button"
        onClick={() => onAdd({ key: r.key, name: r.name, size, group: r.similar_group ?? null, groupLabel: r.similar_group_label })}
        aria-label={inList ? `Dodaj još jedan: ${r.name}. U košarici: ${inList.qty}` : `Dodaj u košaricu: ${r.name}`}
        className="flex w-16 shrink-0 flex-col items-center justify-center border-l border-line text-sea hover:bg-sea-wash"
      >
        <span aria-hidden="true" className="text-2xl font-bold leading-none">+</span>
        {inList && (
          <span aria-hidden="true" className="num mt-0.5 rounded-full bg-tag px-1.5 text-xs font-bold text-ink">
            {inList.qty}
          </span>
        )}
      </button>
    </li>
  )
}
