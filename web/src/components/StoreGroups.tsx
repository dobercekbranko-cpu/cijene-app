import { useId, useState } from 'react'
import type { Store } from '../api'
import { formatDistance, plural } from '../lib/format'
import { ApproxBadge, ChainName, PublishedOn } from './bits'

/** The nearest shop of a group of shops with the same price, and the others when asked for. */
export function GroupedStores({ first, others }: { first: Store; others: Store[] }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="min-w-0 flex-1">
      <ChainName code={first.chain} name={first.chain_name} className="text-lg" />
      <p className="leading-snug">{first.address}</p>
      <p className="text-sm text-ink-soft">
        {formatDistance(first.distance_km, first.location_precision)}
        {first.location_precision === 'town' && <ApproxBadge />}
        {', '}
        <PublishedOn date={first.price_date} />
      </p>
      {others.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="min-h-11 text-left text-sm font-semibold text-sea underline underline-offset-4"
        >
          {open ? 'Sakrij ostale' : `Još ${others.length} ${plural(others.length, 'trgovina', 'trgovine', 'trgovina')}, ista cijena`}
          <span className="sr-only"> ({first.chain_name})</span>
        </button>
      )}
      {others.length > 0 && (
        <ul id={id} hidden={!open} className="mb-2 border-l-2 border-line pl-3 text-sm">
          {open &&
            others.map((s) => (
              <li key={s.id} className="py-1">
                {s.address}, <span className="text-ink-soft">{formatDistance(s.distance_km, s.location_precision, false)}</span>
              </li>
            ))}
        </ul>
      )}
    </div>
  )
}
