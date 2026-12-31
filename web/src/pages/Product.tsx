import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { judgeDiscount } from '../lib/discount'
import { formatDateLong, formatEur, formatDistance, distanceFromYou, formatSize, plural, sizeNote, unitPerLabel } from '../lib/format'
import { ChainName, ErrorNote, PageTitle, PriceFigure, PublishedOn, ShelfTag, Spinner, Stepper } from '../components/bits'
import { HistoryChart } from '../components/HistoryChart'
import { PhotoCredit, ProductPicture } from '../components/ProductPhoto'
import { GroupedStores } from '../components/StoreGroups'
import { groupStores, type StoreGroup } from '../lib/groupStores'
import { ClosestButton, ClosestShopDialog, type ChainChoice } from '../components/ClosestShop'
import { FollowButton } from '../components/FollowButton'
import { ComingSoon } from '../components/ComingSoon'
import { PackList, betterPack, perPiece } from '../components/PackList'
import { MatchSwitch } from '../components/MatchSwitch'
import { useAddToBasket } from '../components/AddToBasket'
import type { ChainElsewhere, Product, ProductAtBest, ProductPricesResponse, SimilarProduct, StorePrice } from '../api'

export default function ProductPage() {
  const { key = '' } = useParams()
  // A new page for every product: opening another pack must never show the old prices under it.
  return <ProductView key={key} productKey={key} />
}

function ProductView({ productKey: key }: { productKey: string }) {
  const { api } = useApp()
  const near = useNear()
  const navigate = useNavigate()
  const [tries, setTries] = useState(0)
  const state = useAsync(near ? (s) => api.productPrices(key, near, s) : null, [key, near?.id, tries])

  return (
    <div className="flex flex-col gap-5">
      <button type="button" onClick={() => navigate(-1)} className="-ml-1 flex min-h-11 items-center gap-1 self-start font-semibold text-sea">
        <span aria-hidden="true">‹</span> Natrag
      </button>
      {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Učitavam cijene…" />}
      {state.status === 'done' && <Loaded data={state.value} />}
      {state.status === 'done' && <HistoryChart productKey={key} />}
    </div>
  )
}

/** Rows of prices before the button for the rest: with twenty chains the page is endless. */
const SHOWN = 8

function Loaded({ data }: { data: ProductPricesResponse }) {
  const { product, prices } = data
  const similar = data.similar ?? []
  const packs = data.packs ?? []
  const elsewhere = data.elsewhere ?? []
  const [closest, setClosest] = useState<ChainChoice | null>(null)
  const near = useNear()
  const size = formatSize(product.quantity, product.unit)
  const best = prices[0]
  const [showAll, setShowAll] = useState(false)
  const groups = groupStores(prices, (p) => [p.effective_price, p.price, p.special_price, p.available].join('|'))
  const about = [product.brand && !product.name.toLowerCase().includes(product.brand.toLowerCase()) ? product.brand : null, sizeNote(product.name, size) ? size : null].filter(Boolean).join(', ')

  return (
    <>
      <div className="-mx-4 -mt-1 bg-card">
        <div className="flex items-end gap-4 px-4 pt-2">
          <ProductPicture p={product} large className="h-44 w-32" />
          <div className="min-w-0 flex-1 self-center pb-3">
            <PageTitle className="!text-[2.05rem] !leading-none">{product.name}</PageTitle>
            {about && <p className="mt-2 text-ink-soft">{about}</p>}
          </div>
        </div>
        <div aria-hidden="true" className="rail" />
        {best ? (
          <BestPrice best={best} product={product} packs={packs} count={prices.length} onClosest={setClosest} />
        ) : (
          <div className="px-4 py-5">
            <h2 className="h-part">Nema ga u blizini</h2>
            <p className="mt-1.5">
              {near?.stores || near?.chains
                ? 'Nijedna trgovina koju ste odabrali nema ovaj proizvod u cjeniku.'
                : `Nijedna trgovina u krugu od ${near?.radius_km} km nema ovaj proizvod u cjeniku.`}{' '}
              {elsewhere.length > 0 ? 'Ispod su lanci koji ga imaju.' : 'Povećajte udaljenost pritiskom na lokaciju na vrhu ekrana.'}
            </p>
            <FollowButton productKey={product.key} name={product.name} size={size} price={null} className="mt-3 w-full" />
          </div>
        )}
      </div>

      <ComingSoon keys={[product.key]} name={false} />

      {prices.length > 0 && (
        <section aria-labelledby="all-h">
          <h2 id="all-h" className="h-part mb-2">
            {prices.length === 1 ? 'Samo jedna trgovina ga ima' : `Cijene u ${prices.length} ${plural(prices.length, 'trgovini', 'trgovine', 'trgovina')}`}
          </h2>
          <PriceRange prices={prices} />
          <ol className="band-list divide-y divide-line">
            {(showAll ? groups : groups.slice(0, SHOWN)).map((g, i) => (
              <PriceRow
                key={g.first.store.id}
                g={g}
                cheapest={g.first.available && g.first.effective_price === best.effective_price}
                // Once per chain, at its best price.
                onClosest={groups.findIndex((x) => x.first.store.chain === g.first.store.chain) === i ? setClosest : undefined}
              />
            ))}
          </ol>
          {!showAll && groups.length > SHOWN && (
            <button type="button" onClick={() => setShowAll(true)} className="mt-3 min-h-12 w-full rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
              Prikaži i više cijene ({groups.length - SHOWN})
            </button>
          )}
        </section>
      )}

      <PackList product={product} best={best} packs={packs} />
      {elsewhere.length > 0 && <Elsewhere chains={elsewhere} narrowed={!!(near?.stores || near?.chains)} onClosest={setClosest} />}
      {similar.length > 0 && <SimilarList items={similar} />}
      <ClosestShopDialog productKey={product.key} productName={product.name} chain={closest} onClose={() => setClosest(null)} />
      <PhotoCredit p={product} />
    </>
  )
}

/** Lowest, average and highest price, when they differ. */
function PriceRange({ prices }: { prices: StorePrice[] }) {
  const all = prices.filter((p) => p.available).map((p) => p.effective_price)
  if (all.length < 3) return null
  const low = Math.min(...all)
  const high = Math.max(...all)
  if (low === high) return <p className="-mt-1 mb-2 text-ink-soft">Svugdje ista cijena.</p>
  const mean = Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 100) / 100
  return (
    <p className="-mt-1 mb-2 text-ink-soft">
      Od <span className="num font-semibold text-ink">{formatEur(low)}</span> do <span className="num font-semibold text-ink">{formatEur(high)}</span>, u prosjeku{' '}
      <span className="num font-semibold text-ink">{formatEur(mean)}</span>.
    </p>
  )
}

/** Chains that sell it, but not in the shops being compared. */
function Elsewhere({ chains, narrowed, onClosest }: { chains: ChainElsewhere[]; narrowed: boolean; onClosest: (c: ChainChoice) => void }) {
  return (
    <section aria-labelledby="else-h">
      <h2 id="else-h" className="h-part">
        Imaju ga i drugi lanci
      </h2>
      <p className="mb-2 mt-1 text-ink-soft">{narrowed ? 'Nisu među trgovinama koje ste odabrali ili su dalje od vas.' : 'U vašem krugu nemaju trgovinu s ovim proizvodom.'}</p>
      <ul className="band-list divide-y divide-line">
        {chains.map((c) => (
          <li key={c.chain} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5">
            <span>
              <ChainName code={c.chain} name={c.chain_name} className="text-lg" />
              <span className="block text-sm text-ink-soft">
                {c.max_price > c.min_price ? 'od ' : ''}
                <span className="num font-semibold text-ink">{formatEur(c.min_price)}</span>
              </span>
            </span>
            <ClosestButton chain={{ code: c.chain, name: c.chain_name }} onOpen={onClosest} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function BestPrice({ best, product, packs, count, onClosest }: { best: StorePrice; product: Product; packs: ProductAtBest[]; count: number; onClosest: (c: ChainChoice) => void }) {
  const { data, setItemQty } = useApp()
  const add = useAddToBasket()
  const inList = data?.list.items.find((i) => i.key === product.key)
  const verdict = judgeDiscount(best)
  const size = formatSize(product.quantity, product.unit)
  const better = betterPack(product, best, packs)

  return (
    <section aria-labelledby="best-h" className="px-4 pb-5">
      <div className="flex items-start gap-4">
        <ShelfTag amount={best.effective_price} size="lg" className="tag-drop -mt-2" />
        <div className="min-w-0 flex-1 pt-3">
          <h2 id="best-h" className="text-sm text-ink-soft">
            Najjeftinije{count > 1 ? ` od ${count} ${plural(count, 'trgovine', 'trgovine', 'trgovina')}` : ''} u blizini
          </h2>
          <p className="leading-snug">
            <ChainName code={best.store.chain} name={best.store.chain_name} className="text-xl" />
            <span className="block">{best.store.address}</span>
            <span className="block text-sm text-ink-soft">
              {distanceFromYou(best.store.distance_km, best.store.location_precision)}
            </span>
            {!best.available && <span className="block text-sm font-semibold text-miss">Trgovina je objavila da je rasprodano.</span>}
          </p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 text-sm text-ink-soft [&>dd]:tabular-nums [&>dd]:text-right [&>dd]:font-semibold [&>dd]:text-ink">
        {best.special_price != null && best.special_price < best.price && (
          <>
            <dt>Redovna cijena</dt>
            <dd>{formatEur(best.price)}</dd>
          </>
        )}
        {perPiece(best.effective_price, product.pack_count) && (
          <>
            <dt>Po komadu, u pakiranju je {product.pack_count} kom</dt>
            <dd>{formatEur(best.effective_price / product.pack_count!)}</dd>
          </>
        )}
        {best.unit_price != null && (
          <>
            <dt>Cijena {unitPerLabel(best.unit_price_per, product.unit)}</dt>
            <dd>{formatEur(best.unit_price)}</dd>
          </>
        )}
        {best.anchor_price != null && (
          <>
            <dt>Bazna cijena{best.anchor_price_date ? `, ${formatDateLong(best.anchor_price_date)}` : ''}</dt>
            <dd>{formatEur(best.anchor_price)}</dd>
          </>
        )}
      </dl>
      <p className="mt-1">
        <PublishedOn start date={best.price_date} />
      </p>

      {verdict.kind === 'real' && (
        <p className="mt-3 border-l-4 border-tag pl-3">
          <strong>Akcija: {verdict.percentOffRegular} % niže od redovne cijene.</strong> {verdict.belowLow30 ? 'Najniža cijena u zadnjih 30 dana.' : ''}
        </p>
      )}
      {verdict.kind !== 'none' && verdict.kind !== 'real' && (
        <p className="mt-3 border-l-4 border-miss pl-3">
          <strong>Oprez: akcija nije najniža cijena.</strong> U zadnjih 30 dana cijena je bila i <span className="num">{formatEur(verdict.low30)}</span>.
        </p>
      )}

      {better && (
        <Link to={`/proizvod/${encodeURIComponent(better.pack.key)}`} className="mt-3 flex min-h-13 items-center justify-between gap-3 rounded-lg bg-sea-wash px-3.5 py-2 text-sea">
          <span className="min-w-0">
            <span className="block font-semibold leading-snug underline underline-offset-4">
              {better.pack.pack_count ? `Pakiranje od ${better.pack.pack_count} kom` : `Pakiranje ${formatSize(better.pack.quantity, better.pack.unit) ?? better.pack.name}`} je povoljnije
            </span>
            <span className="block text-sm text-ink">
              {better.text}
            </span>
          </span>
          <span aria-hidden="true" className="text-2xl leading-none">
            ›
          </span>
        </Link>
      )}

      <div className="mt-4">
        {inList ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="font-semibold">U košarici</span>
            <Stepper value={inList.qty} onChange={(n) => setItemQty(product.key, n)} label={product.name} />
            <Link to="/kosarica" className="min-h-11 content-center font-semibold text-sea underline underline-offset-4">
              Otvori košaricu
            </Link>
            {inList.group && <MatchSwitch item={inList} />}
          </div>
        ) : (
          <button
            type="button"
            onClick={() =>
              add.request({ key: product.key, name: product.name, size, group: product.similar_group ?? null, groupLabel: product.similar_group_label })
            }
            className="min-h-13 w-full rounded-lg bg-sea px-5 text-lg font-bold text-white hover:bg-sea-dark"
          >
            Dodaj u košaricu
          </button>
        )}
        <div className="mt-2.5 flex flex-wrap gap-2.5 [&>*]:grow">
          <ClosestButton chain={{ code: best.store.chain, name: best.store.chain_name }} onOpen={onClosest} className="min-h-12 justify-center" />
          <FollowButton productKey={product.key} name={product.name} size={size} price={best.effective_price} />
        </div>
      </div>
      {add.message && (
        <p role="alert" className="mt-2 text-miss">
          {add.message}
        </p>
      )}
      {add.dialog}
    </section>
  )
}

function PriceRow({ g, cheapest, onClosest }: { g: StoreGroup<StorePrice>; cheapest: boolean; onClosest?: (c: ChainChoice) => void }) {
  const p = g.first
  return (
    <li className="px-4 py-3">
      <div className="flex items-start gap-3">
        <GroupedStores first={p.store} others={g.others.map((o) => o.store)} />
        <div className="flex flex-col items-end text-right">
          {cheapest ? <ShelfTag amount={p.effective_price} size="sm" /> : <PriceFigure amount={p.effective_price} />}
          {cheapest && <span className="sr-only"> (najjeftinije)</span>}
          {!p.available && <p className="text-sm font-semibold text-miss">rasprodano</p>}
          {p.special_price != null && (
            <p className="mt-1 text-sm text-ink-soft">
              <span className="font-semibold text-ink">akcija</span>
              {p.special_price < p.price && (
                <>
                  , prije <span className="num">{formatEur(p.price)}</span>
                </>
              )}
            </p>
          )}
        </div>
      </div>
      {onClosest && <ClosestButton quiet chain={{ code: p.store.chain, name: p.store.chain_name }} onOpen={onClosest} />}
    </li>
  )
}

/** Other products of the same kind. Kept apart from this product's prices, never ranked with them. */
function SimilarList({ items }: { items: SimilarProduct[] }) {
  return (
    <section aria-labelledby="sim-h">
      <h2 id="sim-h" className="h-part">
        Slični proizvodi
      </h2>
      <p className="mb-2 mt-1 text-sm text-ink-soft">Iste vrste i slične veličine, od najjeftinijeg po kilogramu, litri ili komadu.</p>
      <ul className="band-list">
        {items.map((s) => (
          <li key={s.key} className="on-shelf">
            <Link to={`/proizvod/${encodeURIComponent(s.key)}`} className="flex items-end gap-3 px-4 pt-3 hover:text-sea focus-visible:-outline-offset-4">
              <ProductPicture p={s} className="h-[4.75rem] w-14" />
              <span className="min-w-0 flex-1 pb-2.5">
                <span className="block font-semibold leading-tight">
                  {s.name}
                  <span className="font-normal text-ink-soft">{sizeNote(s.name, formatSize(s.quantity, s.unit))}</span>
                </span>
                {s.store && (
                  <span className="mt-0.5 block text-sm text-ink-soft">
                    {s.store.chain_name}, {formatDistance(s.store.distance_km, s.store.location_precision, false)}
                  </span>
                )}
              </span>
              <span className="flex flex-col items-end pb-2.5 text-right">
                <PriceFigure amount={s.effective_price} className="text-[1.9rem]" />
                {s.unit_price != null && (
                  <span className="num text-xs text-ink-soft">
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
