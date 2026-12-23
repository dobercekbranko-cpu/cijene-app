import { useId } from 'react'
import { useApp, useNear } from '../state/AppState'
import { bestSplit, TIME_VALUES } from '../lib/split'
import { formatEur, formatKm, plural } from '../lib/format'
import type { StoreBasket } from '../api'
import { ChainName, Price } from './bits'

/** "Buy it in two stores": what that saves, and what it costs in distance and time. */
export function SplitCard({ baskets, names }: { baskets: StoreBasket[]; names: Map<string, string> }) {
  const { data, setTimeValue } = useApp()
  const near = useNear()
  const id = useId()
  const rate = data?.settings.timeValue ?? 0
  if (!near) return null
  const plan = bestSplit(baskets, near, rate)
  // Not worth it at the person's rate, but it would be if time cost nothing: keep the choice visible.
  const free = plan ?? (rate > 0 ? bestSplit(baskets, near, 0) : null)
  if (!free) return null

  return (
    <section aria-labelledby={`${id}-h`} aria-live="off" className="rounded-2xl border border-line bg-card p-4">
      <h2 id={`${id}-h`} className="font-display text-xl font-bold">
        {free.saving === null ? 'Sve možete kupiti u dvije trgovine' : 'Isplati li se ići u dvije trgovine?'}
      </h2>
      {plan ? (
        <>
          <p className="mt-1">
            {plan.saving !== null ? (
              <>
                Ukupno <Price amount={plan.total} />, to je <strong>{formatEur(plan.saving)} manje</strong> nego u jednoj trgovini.
              </>
            ) : (
              <>
                Ukupno <Price amount={plan.total} />.
              </>
            )}{' '}
            Put je duži za oko {formatKm(plan.extraKm)} i traje oko {plan.extraMinutes} {plural(plan.extraMinutes, 'minutu', 'minute', 'minuta')} više.
            {rate > 0 && plan.saving !== null && (
              <> Kad odbijemo vaše vrijeme, ostaje oko {formatEur(plan.saving - plan.timeCost)}.</>
            )}
          </p>
          <ol className="mt-3 flex flex-col gap-3">
            {plan.parts.map((p) => (
              <li key={p.store.id} className="border-t border-line pt-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span>
                    <ChainName code={p.store.chain} name={p.store.chain_name} />, <span className="text-ink-soft">{p.store.address}</span>
                  </span>
                  <Price amount={p.total} className="shrink-0" />
                </div>
                <p className="mt-0.5 text-sm text-ink-soft">
                  {p.keys.length} {plural(p.keys.length, 'proizvod', 'proizvoda', 'proizvoda')}: {p.keys.map((k) => names.get(k) ?? k).join(', ')}
                </p>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="mt-1">Ne isplati se: put u drugu trgovinu stoji vas više vremena nego što biste uštedjeli.</p>
      )}
      <label htmlFor={`${id}-t`} className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 text-sm font-semibold">
        Koliko vam vrijedi sat vremena?
        <select
          id={`${id}-t`}
          value={rate}
          onChange={(e) => setTimeValue(Number(e.target.value))}
          className="min-h-11 rounded-xl border border-line bg-card px-3 font-normal"
        >
          {TIME_VALUES.map((v) => (
            <option key={v} value={v}>
              {v === 0 ? 'Ne računaj vrijeme' : `${v} € na sat`}
            </option>
          ))}
        </select>
      </label>
    </section>
  )
}
