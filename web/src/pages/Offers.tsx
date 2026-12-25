import { useState } from 'react'
import { Link } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatDistance, formatEur, formatSize, plural, sizeNote } from '../lib/format'
import { ChainName, ErrorNote, PageTitle, PublishedOn, ShelfTag, Spinner } from '../components/bits'
import { AddButton } from '../components/AddButton'
import { ProductPicture } from '../components/ProductPhoto'
import { useAddToBasket } from '../components/AddToBasket'
import type { Offer } from '../api'

/** Special offers in nearby stores, biggest discount first. */
export default function OffersPage() {
  const { api, meta } = useApp()
  const near = useNear()
  const [chain, setChain] = useState('')
  const [category, setCategory] = useState('')
  const categories = useAsync((s) => api.categories(s), [])
  const state = useAsync(
    near ? (s) => api.offers({ ...near, limit: 60, chains: chain ? [chain] : near.chains, category: category || undefined }, s) : null,
    [near?.id, chain, category],
  )
  const add = useAddToBasket()
  const list = state.status === 'done' ? state.value.offers : []

  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageTitle>Akcije u blizini</PageTitle>
        <p className="mt-2 text-ink-soft">
          Najveći popusti u krugu od {near?.radius_km} km, prema redovnoj cijeni koju je lanac objavio.
        </p>
      </div>

      {meta && meta.chains.length > 1 && (
        <label className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
          Lanac
          <select
            value={chain}
            onChange={(e) => setChain(e.target.value)}
            className="min-h-12 grow rounded-lg border-2 border-ink bg-card px-3 font-normal"
          >
            <option value="">Svi lanci</option>
            {meta.chains.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {categories.status === 'done' && categories.value.departments.length > 0 && (
        <label className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
          Vrsta
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-12 grow rounded-lg border-2 border-ink bg-card px-3 font-normal">
            <option value="">Sve vrste</option>
            {categories.value.departments.map((d) => (
              <optgroup key={d.name} label={d.name}>
                {d.categories.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}

      {state.status === 'error' && <ErrorNote message={state.message} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Tražim akcije…" />}
      {state.status === 'done' && (
        <section aria-labelledby="off-h">
          <h2 id="off-h" className="h-part mb-2" aria-live="polite">
            {list.length === 0 ? 'Nema akcija u ovom krugu' : `${list.length} ${plural(list.length, 'proizvod', 'proizvoda', 'proizvoda')} na akciji`}
          </h2>
          {list.length === 0 && <p className="text-ink-soft">Povećajte udaljenost pritiskom na lokaciju na vrhu ekrana ili odaberite sve lance.</p>}
          <ul className="band-list">
            {list.map((o) => (
              <OfferRow key={o.key} o={o} onAdd={() =>
                add.request({ key: o.key, name: o.name, size: formatSize(o.quantity, o.unit), group: o.similar_group ?? null, groupLabel: o.similar_group_label })
              } />
            ))}
          </ul>
          {add.message && (
            <p role="alert" className="mt-2 text-miss">
              {add.message}
            </p>
          )}
          {add.dialog}
        </section>
      )}
    </div>
  )
}

function OfferRow({ o, onAdd }: { o: Offer; onAdd: () => void }) {
  return (
    <li className="on-shelf flex items-end gap-2 pr-4">
      <Link to={`/proizvod/${encodeURIComponent(o.key)}`} className="flex min-w-0 flex-1 items-end gap-3 pl-4 pt-4 hover:text-sea focus-visible:-outline-offset-4">
        <ProductPicture p={o} className="h-24 w-16" />
        <span className="flex min-w-0 flex-1 flex-col pb-3">
          <span className="font-semibold leading-tight">
            {o.name}
            <span className="font-normal text-ink-soft">{sizeNote(o.name, formatSize(o.quantity, o.unit))}</span>
          </span>
          <span className="mt-1.5 flex items-end gap-2.5">
            <ShelfTag amount={o.special_price} size="sm" />
            <span className="text-sm leading-snug text-ink-soft">
              <strong className="text-base text-ink">{o.percent_off} % niže</strong>
              <br />
              umjesto <span className="num">{formatEur(o.regular_price)}</span>
            </span>
          </span>
          {o.weak && <span className="mt-1 text-sm font-semibold text-miss">Oprez: u zadnjih 30 dana bilo je i jeftinije.</span>}
          <span className="mt-1.5 text-sm leading-snug text-ink-soft">
            <ChainName code={o.store.chain} name={o.store.chain_name} className="text-ink" />, {o.store.address},{' '}
            {formatDistance(o.store.distance_km, o.store.location_precision, false)}, <PublishedOn date={o.store.price_date} />
          </span>
        </span>
      </Link>
      <AddButton productKey={o.key} name={o.name} onAdd={onAdd} className="mb-3" />
    </li>
  )
}
