import { Link, useNavigate, useParams } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { judgeDiscount } from '../lib/discount'
import { formatDateLong, formatEur, formatDistance, distanceFromYou, formatSize, plural, unitPerLabel } from '../lib/format'
import { ApproxBadge, ChainName, ErrorNote, PageTitle, Price, PublishedOn, ShelfTag, Spinner, Stepper } from '../components/bits'
import { HistoryChart } from '../components/HistoryChart'
import { ProductPhoto } from '../components/ProductPhoto'
import { MatchSwitch } from '../components/MatchSwitch'
import { useAddToBasket } from '../components/AddToBasket'
import type { Product, ProductPricesResponse, SimilarProduct, StorePrice } from '../api'

export default function ProductPage() {
  const { key = '' } = useParams()
  const { api } = useApp()
  const near = useNear()
  const navigate = useNavigate()
  const state = useAsync(near ? (s) => api.productPrices(key, near, s) : null, [key, near?.lat, near?.lon, near?.radius_km])

  return (
    <div className="flex flex-col gap-5">
      <button type="button" onClick={() => navigate(-1)} className="-ml-1 flex min-h-11 items-center gap-1 self-start font-semibold text-sea">
        <span aria-hidden="true">‹</span> Natrag
      </button>
      {state.status === 'error' && <ErrorNote message={state.message} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Učitavam cijene…" />}
      {state.status === 'done' && <Loaded data={state.value} />}
      {state.status === 'done' && <HistoryChart productKey={key} />}
    </div>
  )
}

function Loaded({ data }: { data: ProductPricesResponse }) {
  const { product, prices } = data
  const similar = data.similar ?? []
  const near = useNear()
  const size = formatSize(product.quantity, product.unit)
  const best = prices[0]

  return (
    <>
      <div>
        <PageTitle className="!text-[1.65rem]">{product.name}</PageTitle>
        <p className="mt-1 text-ink-soft">
          {[product.brand, size].filter(Boolean).join(', ')}
          {product.key.startsWith('ean:') && <span className="num">{`, barkod ${product.key.slice(4)}`}</span>}
        </p>
        <ProductPhoto src={product.image_url} credit={product.image_credit} sourcePage={product.image_source_page} className="mt-3" />
      </div>

      {!best ? (
        <div className="rounded-2xl border border-line bg-card p-5">
          <h2 className="font-display text-xl font-bold">Nema ga u blizini</h2>
          <p className="mt-1">
            Nijedna trgovina u krugu od {near?.radius_km} km nema ovaj proizvod u cjeniku. Povećajte udaljenost pritiskom na lokaciju na vrhu ekrana
            {similar.length > 0 ? ' ili pogledajte slične proizvode ispod.' : '.'}
          </p>
        </div>
      ) : (
        <BestCard best={best} product={product} count={prices.length} />
      )}

      {prices.length > 0 && (
        <section aria-labelledby="all-h">
          <h2 id="all-h" className="mb-2 font-display text-xl font-bold">
            Ovaj proizvod u {prices.length} {plural(prices.length, 'trgovini', 'trgovine', 'trgovina')}
          </h2>
          <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
            {prices.map((p, i) => (
              <PriceRow key={p.store.id} p={p} cheapest={i === 0 || p.effective_price === best.effective_price} />
            ))}
          </ol>
        </section>
      )}

      {similar.length > 0 && <SimilarList items={similar} />}
    </>
  )
}

function BestCard({ best, product, count }: { best: StorePrice; product: Product; count: number }) {
  const { data, setItemQty } = useApp()
  const add = useAddToBasket()
  const inList = data?.list.items.find((i) => i.key === product.key)
  const verdict = judgeDiscount(best)
  const size = formatSize(product.quantity, product.unit)

  return (
    <section aria-labelledby="best-h" className="rounded-2xl bg-ink p-5 text-white">
      <h2 id="best-h" className="text-white/80">
        Najjeftinije {count > 1 ? `od ${count} trgovina` : ''} u blizini
      </h2>
      <div className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-2">
        <ShelfTag amount={best.effective_price} size="lg" className="tag-drop" />
        {best.special_price != null && best.special_price < best.price && (
          <span className="pb-1 text-white/80">
            <span className="sr-only">Redovna cijena </span>
            <s className="num">{formatEur(best.price)}</s>
          </span>
        )}
      </div>
      <p className="mt-3 text-lg">
        <ChainName code={best.store.chain} name={best.store.chain_name} className="text-white" />, {best.store.address}
      </p>
      <p className="text-white/80">
        {distanceFromYou(best.store.distance_km, best.store.location_precision)}
        {best.store.location_precision === 'town' && ' (približna lokacija)'}. <PublishedOn start date={best.price_date} className="!text-white/80" />
      </p>
      {best.unit_price != null && (
        <p className="num text-white/80">
          {formatEur(best.unit_price)} {unitPerLabel(best.unit_price_per, product.unit)}
        </p>
      )}

      {verdict.kind !== 'none' && (
        <p className={`mt-3 rounded-lg px-3 py-2 ${verdict.kind === 'real' ? 'bg-white/10' : 'bg-tag text-ink'}`}>
          {verdict.kind === 'real' ? (
            <>
              <strong>Akcija {verdict.percentOffRegular} % niže od redovne cijene.</strong>{' '}
              {verdict.belowLow30 ? 'Najniža cijena u zadnjih 30 dana.' : ''}
            </>
          ) : (
            <>
              <strong>Oprez: akcija nije najniža cijena.</strong> U zadnjih 30 dana bilo je i {formatEur(verdict.low30)}.
            </>
          )}
        </p>
      )}
      {best.anchor_price != null && (
        <p className="mt-2 text-sm text-white/80">
          Bazna cijena{best.anchor_price_date ? ` (${formatDateLong(best.anchor_price_date)})` : ''}: {formatEur(best.anchor_price)}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {inList ? (
          <>
            <span className="font-semibold">U košarici:</span>
            <div className="text-ink">
              <Stepper value={inList.qty} onChange={(n) => setItemQty(product.key, n)} label={product.name} />
            </div>
            <Link to="/kosarica" className="min-h-11 content-center font-semibold text-tag underline underline-offset-4">
              Otvori košaricu
            </Link>
            {inList.group && <MatchSwitch item={inList} tone="dark" />}
          </>
        ) : (
          <button
            type="button"
            onClick={() =>
              add.request({ key: product.key, name: product.name, size, group: product.similar_group ?? null, groupLabel: product.similar_group_label })
            }
            className="min-h-12 rounded-xl bg-tag px-5 font-bold text-ink hover:bg-tag-deep"
          >
            Dodaj u košaricu
          </button>
        )}
      </div>
      {add.message && (
        <p role="alert" className="mt-2 text-tag">
          {add.message}
        </p>
      )}
      {add.dialog}
    </section>
  )
}

function PriceRow({ p, cheapest }: { p: StorePrice; cheapest: boolean }) {
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <ChainName code={p.store.chain} name={p.store.chain_name} />
        <p className="text-ink-soft">{p.store.address}</p>
        <p className="text-sm text-ink-soft">
          {formatDistance(p.store.distance_km, p.store.location_precision)}
          {p.store.location_precision === 'town' && <ApproxBadge />}
          {', '}
          <PublishedOn date={p.price_date} />
        </p>
      </div>
      <div className="text-right">
        {cheapest ? <ShelfTag amount={p.effective_price} size="sm" /> : <Price amount={p.effective_price} className="text-xl" />}
        {cheapest && <span className="sr-only"> (najjeftinije)</span>}
        {p.special_price != null && (
          <p className="text-sm">
            <span className="font-semibold text-sea">akcija</span>
            {p.special_price < p.price && (
              <>
                {' '}
                <span className="sr-only">redovna cijena</span>
                <s className="num text-ink-soft">{formatEur(p.price)}</s>
              </>
            )}
          </p>
        )}
      </div>
    </li>
  )
}

/** Other products of the same kind. Kept apart from this product's prices, never ranked with them. */
function SimilarList({ items }: { items: SimilarProduct[] }) {
  return (
    <section aria-labelledby="sim-h">
      <h2 id="sim-h" className="font-display text-xl font-bold">
        Slični proizvodi
      </h2>
      <p className="mb-2 text-sm text-ink-soft">
        Nije isti proizvod: iste vrste i slične veličine pakiranja, poredano po cijeni za kilogram, litru ili komad.
      </p>
      <ul className="flex flex-col gap-2">
        {items.map((s) => (
          <li key={s.key}>
            <Link
              to={`/proizvod/${encodeURIComponent(s.key)}`}
              className="flex items-center gap-3 rounded-xl border border-dashed border-ink-soft/60 bg-card px-3 py-3 hover:border-sea"
            >
              <ProductPhoto src={s.thumb_url ?? s.image_url} credit={s.image_credit} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-ink-soft">sličan proizvod</span>
                <span className="block font-semibold leading-snug">{s.name}</span>
                {s.store && (
                  <span className="block text-sm text-ink-soft">
                    {s.store.chain_name}, {formatDistance(s.store.distance_km, s.store.location_precision, false)}
                  </span>
                )}
              </span>
              <span className="text-right">
                <Price amount={s.effective_price} className="text-lg" />
                {s.unit_price != null && (
                  <span className="num block text-xs text-ink-soft">
                    {formatEur(s.unit_price)} {unitPerLabel(s.unit_price_per, s.unit)}
                  </span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
