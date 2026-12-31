import { Link } from 'react-router'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatDateShort, formatEur } from '../lib/format'
import type { ComingOffer, ProductKey } from '../api'
import { ChainName } from './bits'

/** "On offer from Saturday": offers of these products that start in the next days and are cheaper
 *  than the regular price now. Nothing when there are none, or when the answer does not come. */
export function ComingSoon({ keys, name = true }: { keys: ProductKey[]; /** False on the page of the product itself. */ name?: boolean }) {
  const { api } = useApp()
  const state = useAsync(keys.length ? (s) => api.comingOffers(s) : null, [keys.length > 0])
  const wanted = new Set(keys)
  const list = state.status === 'done' ? state.value.offers.filter((o) => o.key && wanted.has(o.key) && o.now_price !== null && o.price < o.now_price) : []
  if (!list.length) return null
  return (
    <section aria-labelledby="soon-h" className="band border-l-4 !border-l-tag">
      <h2 id="soon-h" className="h-part">
        Uskoro jeftinije
      </h2>
      <ul className="mt-1 divide-y divide-line">
        {list.slice(0, 8).map((o) => (
          <li key={`${o.chain} ${o.key} ${o.valid_from}`} className="py-2">
            <ComingLine o={o} name={name} />
          </li>
        ))}
      </ul>
      <Link to="/uskoro" className="inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
        Sve akcije koje dolaze
      </Link>
    </section>
  )
}

export function ComingLine({ o, name = true }: { o: ComingOffer; name?: boolean }) {
  const words = [o.name, o.size].filter(Boolean).join(', ')
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1 leading-snug">
        {name &&
          (o.key ? (
            <Link to={`/proizvod/${encodeURIComponent(o.key)}`} className="font-semibold hover:text-sea">
              {words}
            </Link>
          ) : (
            <span className="font-semibold">{words}</span>
          ))}
        <span className="block text-sm text-ink-soft">
          <ChainName code={o.chain} name={o.chain_name} />, od {formatDateShort(o.valid_from)} do {formatDateShort(o.valid_to)}
        </span>
      </div>
      <p className="shrink-0 text-right">
        <strong className="num text-xl">{formatEur(o.price)}</strong>
        {o.now_price !== null && o.price < o.now_price && <span className="num block text-sm text-ink-soft">sada {formatEur(o.now_price)}</span>}
      </p>
    </div>
  )
}
