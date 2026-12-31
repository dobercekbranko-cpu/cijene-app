import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatDistance, formatEur, formatSize, plural, sizeNote } from '../lib/format'
import { ChainName, ErrorNote, PageTitle, PublishedOn, ShelfTag, Spinner } from '../components/bits'
import { AddButton } from '../components/AddButton'
import { ProductPicture } from '../components/ProductPhoto'
import { useAddToBasket } from '../components/AddToBasket'
import { groupOffers, type OfferGroup } from '../lib/groupOffers'
import type { Offer } from '../api'

/** The most offers one page brings. */
const LIMIT = 100

/** Special offers in nearby stores, biggest discount first. */
export default function OffersPage() {
  const { api, meta } = useApp()
  const near = useNear()
  const [search] = useSearchParams()
  const [chain, setChain] = useState(search.get('lanac') ?? '')
  const [category, setCategory] = useState('')
  const [tries, setTries] = useState(0)
  const id = [near?.id, chain, category].join()
  const categories = useAsync((s) => api.categories(s), [tries])
  const state = useAsync(
    near ? (s) => api.offers({ ...near, limit: LIMIT, chains: chain ? [chain] : near.chains, category: category || undefined }, s).then((r) => ({ ...r, of: id })) : null,
    [id, tries],
  )
  const add = useAddToBasket()
  // While another choice loads, the old rows stay, paler.
  const old = state.status === 'done' && state.value.of !== id
  const list = state.status === 'done' ? state.value.offers : []

  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageTitle>Akcije u blizini</PageTitle>
        <p className="mt-2 text-ink-soft">
          {near?.stores ? 'Najveći popusti u trgovinama koje ste odabrali' : `Najveći popusti u krugu od ${near?.radius_km} km`}, prema redovnoj cijeni koju je lanac objavio.
        </p>
      </div>

      {/* Both stand here from the start, so the offers do not jump when the names arrive. */}
      <div className="grid grid-cols-2 gap-2.5">
        <label className="min-w-0 font-semibold">
          Lanac
          <select value={chain} onChange={(e) => setChain(e.target.value)} disabled={!meta} className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-2 font-normal">
            <option value="">Svi lanci</option>
            {meta?.chains.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 font-semibold">
          Vrsta
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={categories.status !== 'done'}
            className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-2 font-normal"
          >
            <option value="">Sve vrste</option>
            {categories.status === 'done' &&
              categories.value.departments.map((d) => (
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
      </div>

      <Link to="/uskoro" className="-my-1 inline-flex min-h-11 items-center self-start font-semibold text-sea underline underline-offset-4">
        Akcije koje tek dolaze
      </Link>

      {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Tražim akcije…" />}
      {state.status === 'done' && (
        <section aria-labelledby="off-h" aria-busy={old} className={old ? 'opacity-60' : ''}>
          <h2 id="off-h" className="h-part mb-2" aria-live="polite">
            {list.length === 0 ? 'Nema takvih akcija' : list.length >= LIMIT ? `Prvih ${list.length} proizvoda na akciji` : `${list.length} ${plural(list.length, 'proizvod', 'proizvoda', 'proizvoda')} na akciji`}
          </h2>
          {list.length === 0 && (
            <>
              <p className="text-ink-soft">Povećajte udaljenost pritiskom na lokaciju na vrhu ekrana{(chain || category) && ' ili pogledajte sve akcije'}.</p>
              {(chain || category) && (
                <button
                  type="button"
                  onClick={() => {
                    setChain('')
                    setCategory('')
                  }}
                  className="mt-3 min-h-12 w-full rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash"
                >
                  Prikaži sve akcije
                </button>
              )}
            </>
          )}
          <ul className={list.length ? 'band-list' : 'hidden'}>
            {groupOffers(list).map((g) => (
              <OfferRows key={g.first.key} g={g} onAdd={(o) =>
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

/** A product on offer, and behind a button the others of its kind at the same price. */
function OfferRows({ g, onAdd }: { g: OfferGroup; onAdd: (o: Offer) => void }) {
  const [open, setOpen] = useState(false)
  const n = g.others.length
  return (
    <>
      <OfferRow o={g.first} onAdd={() => onAdd(g.first)} />
      {n > 0 && (
        <li className="px-4">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="min-h-12 font-semibold text-sea underline underline-offset-4">
            {open ? 'Sakrij ostale' : `Još ${n} po istoj cijeni`}
          </button>
        </li>
      )}
      {open && g.others.map((o) => <OfferRow key={o.key} o={o} onAdd={() => onAdd(o)} />)}
    </>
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
