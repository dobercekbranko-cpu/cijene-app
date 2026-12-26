import { Link } from 'react-router'
import { formatDistance, formatEur, formatSize, sizeNote, unitPerLabel } from '../lib/format'
import type { Product, ProductAtBest, ProductsResponse, StorePrice } from '../api'
import { PriceFigure } from './bits'
import { ProductPicture } from './ProductPhoto'

export type { ProductsResponse }

/** "0,30 € po komadu, 3,97 € po kg" */
export function perPiece(price: number | null, pieces: number | null | undefined): string | null {
  return price != null && pieces && pieces > 1 ? `${formatEur(Math.round((price / pieces) * 100) / 100)} po komadu` : null
}

/** The pack that is clearly cheaper than this product for the same amount (3 % or more), and why in words. */
export function betterPack(product: Product, best: StorePrice, packs: ProductAtBest[]): { pack: ProductAtBest; text: string } | null {
  if (best.unit_price == null) return null
  const same = packs.filter((p) => p.unit_price != null && p.min_price != null && p.unit_price_per === best.unit_price_per)
  if (!same.length) return null
  const pack = same.reduce((a, b) => (b.unit_price! < a.unit_price! ? b : a))
  if (pack.unit_price! > best.unit_price * 0.97) return null
  const where = pack.store ? `, ${pack.store.chain_name}` : ''
  const piece = perPiece(pack.min_price, pack.pack_count)
  const text = piece && !product.pack_count
    ? `${piece} umjesto ${formatEur(best.effective_price)}${where}`
    : `${formatEur(pack.unit_price!)} ${unitPerLabel(pack.unit_price_per, pack.unit)} umjesto ${formatEur(best.unit_price)}${where}`
  return { pack, text }
}

interface Row {
  key: string
  label: string
  price: number | null
  unit: number | null
  per: ProductAtBest['unit_price_per']
  where: string | null
}

/** The same product in every pack size: what a piece and a kilogram cost in each. The cheapest
 *  way to buy it is named in words. */
export function PackList({ product, best, packs }: { product: Product; best: StorePrice | undefined; packs: ProductAtBest[] }) {
  if (!packs.length) return null
  const mine: Row & { p: Product } = {
    p: product,
    key: product.key,
    label: product.name,
    price: best?.effective_price ?? null,
    unit: best?.unit_price ?? null,
    per: best?.unit_price_per ?? null,
    where: null,
  }
  const others = packs.map((p) => ({
    p,
    key: p.key,
    label: p.name,
    price: p.min_price,
    unit: p.unit_price,
    per: p.unit_price_per,
    where: p.store ? `${p.store.chain_name}, ${formatDistance(p.store.distance_km, p.store.location_precision, false)}` : null,
  }))
  const priced = [mine, ...others].filter((r) => r.unit != null && r.price != null)
  const cheapest = priced.length > 1 ? priced.reduce((a, b) => (b.unit! < a.unit! ? b : a)) : null
  const second = cheapest ? Math.min(...priced.filter((r) => r !== cheapest).map((r) => r.unit!)) : 0
  const saves = cheapest && mine.unit != null && cheapest !== mine ? Math.round((1 - cheapest.unit! / mine.unit) * 100) : 0

  return (
    <section aria-labelledby="packs-h">
      <h2 id="packs-h" className="h-part">
        Druga pakiranja
      </h2>
      <p className="mb-2 mt-1 text-ink-soft">
        {cheapest === mine && second > mine.unit!
          ? 'Ovo pakiranje je najpovoljnije kad se preračuna na istu količinu.'
          : saves > 0
            ? `Za istu količinu možete platiti ${saves} % manje.`
            : 'Isti proizvod, druga veličina.'}
      </p>
      <ul className="band-list">
        {others.map((r) => (
          <li key={r.key} className="on-shelf">
            <Link to={`/proizvod/${encodeURIComponent(r.key)}`} className="flex items-end gap-3 px-4 pt-3 hover:text-sea focus-visible:-outline-offset-4">
              <ProductPicture p={r.p} className="h-[4.75rem] w-14" />
              <span className="min-w-0 flex-1 pb-2.5">
                <span className="block font-semibold leading-tight">
                  {r.label}
                  <span className="font-normal text-ink-soft">{sizeNote(r.label, formatSize(r.p.quantity, r.p.unit))}</span>
                </span>
                <span className="mt-0.5 block text-sm text-ink-soft">
                  {r.p.pack_count ? `${r.p.pack_count} kom u pakiranju. ` : ''}
                  {r.where ?? (r.p.price_elsewhere != null ? `Nema u blizini, drugdje od ${formatEur(r.p.price_elsewhere)}` : 'Nema u blizini')}
                </span>
                {r === cheapest && saves > 0 && <span className="mt-1 inline-block rounded bg-tag px-1.5 text-sm font-bold text-tag-ink">najpovoljnije</span>}
              </span>
              {r.price != null && (
                <span className="flex flex-col items-end pb-2.5 text-right">
                  <PriceFigure amount={r.price} className="text-[1.9rem]" />
                  {perPiece(r.price, r.p.pack_count) && <span className="num text-sm font-semibold">{perPiece(r.price, r.p.pack_count)}</span>}
                  {r.unit != null && (
                    <span className="num text-xs text-ink-soft">
                      {formatEur(r.unit)} {unitPerLabel(r.per, r.p.unit)}
                    </span>
                  )}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
