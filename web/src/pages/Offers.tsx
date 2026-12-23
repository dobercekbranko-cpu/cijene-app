import { useState } from 'react'
import { Link } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatDistance, formatEur, formatSize, plural } from '../lib/format'
import { ApproxBadge, ChainName, ErrorNote, PageTitle, Price, PublishedOn, Spinner } from '../components/bits'
import { ProductPhoto } from '../components/ProductPhoto'
import { useAddToBasket } from '../components/AddToBasket'
import type { Offer } from '../api'

/** Special offers in nearby stores, biggest discount first. */
export default function OffersPage() {
  const { api, meta } = useApp()
  const near = useNear()
  const [chain, setChain] = useState('')
  const state = useAsync(
    near ? (s) => api.offers({ ...near, limit: 40, chains: chain ? [chain] : undefined }, s) : null,
    [near?.lat, near?.lon, near?.radius_km, chain],
  )
  const add = useAddToBasket()
  const list = state.status === 'done' ? state.value.offers : []

  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageTitle>Akcije u blizini</PageTitle>
        <p className="mt-1 text-ink-soft">
          Najveći popusti u trgovinama u krugu od {near?.radius_km} km. Popust računamo od redovne cijene koju je lanac objavio.
        </p>
      </div>

      {meta && meta.chains.length > 1 && (
        <label className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
          Lanac
          <select
            value={chain}
            onChange={(e) => setChain(e.target.value)}
            className="min-h-11 rounded-xl border border-line bg-card px-3 font-normal"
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

      {state.status === 'error' && <ErrorNote message={state.message} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Tražim akcije…" />}
      {state.status === 'done' && (
        <section aria-labelledby="off-h">
          <h2 id="off-h" className="mb-2 text-lg font-bold" aria-live="polite">
            {list.length === 0 ? 'Nema akcija u ovom krugu' : `${list.length} ${plural(list.length, 'proizvod', 'proizvoda', 'proizvoda')} na akciji`}
          </h2>
          {list.length === 0 && <p className="text-ink-soft">Povećajte udaljenost pritiskom na lokaciju na vrhu ekrana ili odaberite sve lance.</p>}
          <ul className="flex flex-col gap-2">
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
  const { data } = useApp()
  const inList = data?.list.items.find((i) => i.key === o.key)
  return (
    <li className="flex items-stretch overflow-hidden rounded-xl border border-line bg-card">
      <Link to={`/proizvod/${encodeURIComponent(o.key)}`} className="flex min-h-16 flex-1 items-center gap-3 py-3 pl-3 pr-2 hover:bg-sea-wash/50">
        <ProductPhoto src={o.thumb_url ?? o.image_url} credit={o.image_credit} size="sm" />
        <span className="flex min-w-0 flex-col">
          <span className="font-semibold leading-snug">{o.name}</span>
          <span className="mt-0.5">
            <Price amount={o.special_price} className="text-lg" />{' '}
            <span className="text-sm text-ink-soft">
              umjesto <span className="num">{formatEur(o.regular_price)}</span>, <strong className="text-sea">{o.percent_off} % niže</strong>
            </span>
          </span>
          {o.weak && <span className="text-sm text-miss">Oprez: u zadnjih 30 dana bilo je i jeftinije.</span>}
          <span className="mt-0.5 text-sm text-ink-soft">
            <ChainName code={o.store.chain} name={o.store.chain_name} className="text-ink" />, {o.store.address},{' '}
            {formatDistance(o.store.distance_km, o.store.location_precision, false)}
            {o.store.location_precision === 'town' && <ApproxBadge />}, <PublishedOn date={o.store.price_date} />
          </span>
        </span>
      </Link>
      <button
        type="button"
        onClick={onAdd}
        aria-label={inList ? `Dodaj još jedan: ${o.name}. U košarici: ${inList.qty}` : `Dodaj u košaricu: ${o.name}`}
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
