import { Link } from 'react-router'
import { formatDistance, formatEur, formatSize, sizeNote, unitPerLabel } from '../lib/format'
import type { ProductAtBest } from '../api'
import { AddButton } from './AddButton'
import type { useAddToBasket } from './AddToBasket'
import { ChainName, PriceFigure, ShelfTag } from './bits'
import { perPiece } from './PackList'
import { ProductPicture } from './ProductPhoto'

/** A product standing on the shelf with its best nearby price and where that is. */
export function ProductRow({ p, onAdd, note }: { p: ProductAtBest; onAdd: ReturnType<typeof useAddToBasket>['request']; note?: React.ReactNode }) {
  const size = formatSize(p.quantity, p.unit)
  const piece = perPiece(p.min_price, p.pack_count)
  return (
    <li className="on-shelf flex items-end gap-2 pr-4">
      <Link to={`/proizvod/${encodeURIComponent(p.key)}`} className="flex min-w-0 flex-1 items-end gap-3 pl-4 pt-3 hover:text-sea focus-visible:-outline-offset-4">
        <ProductPicture p={p} className="h-20 w-14" />
        <span className="flex min-w-0 flex-1 flex-col pb-2.5">
          <span className="font-semibold leading-tight">
            {p.name}
            <span className="font-normal text-ink-soft">{sizeNote(p.name, size)}</span>
          </span>
          {p.min_price != null ? (
            <span className="mt-1 flex items-end gap-2">
              {p.on_special ? <ShelfTag amount={p.min_price} size="sm" /> : <PriceFigure amount={p.min_price} className="text-[1.9rem]" />}
              <span className="pb-0.5 text-sm leading-tight text-ink-soft">
                {p.regular_price != null && (
                  <>
                    prije <span className="num">{formatEur(p.regular_price)}</span>
                    <br />
                  </>
                )}
                {p.unit_price != null && !p.per_kg && (
                  <span className="num">
                    {formatEur(p.unit_price)} {unitPerLabel(p.unit_price_per, p.unit)}
                  </span>
                )}
                {p.per_kg && 'po kg'}
              </span>
            </span>
          ) : (
            <span className="mt-1 text-sm text-ink-soft">
              Nema u blizini{p.price_elsewhere != null && <>; drugdje od {formatEur(p.price_elsewhere)}</>}
            </span>
          )}
          {piece && (
            <span className="num mt-1 text-sm font-semibold">
              {p.pack_count} kom, {piece}
            </span>
          )}
          {p.store && (
            <span className="mt-1 text-sm leading-snug text-ink-soft">
              <ChainName code={p.store.chain} name={p.store.chain_name} className="text-ink" />, {formatDistance(p.store.distance_km, p.store.location_precision, false)}
            </span>
          )}
          {note}
        </span>
      </Link>
      <AddButton
        productKey={p.key}
        name={p.name}
        onAdd={() => onAdd({ key: p.key, name: p.name, size, group: p.similar_group ?? null, groupLabel: p.similar_group_label })}
        className="mb-3"
      />
    </li>
  )
}
