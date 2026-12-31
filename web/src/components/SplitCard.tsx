import { useId, useState } from 'react'
import { useApp, useNear } from '../state/AppState'
import { bestSplit, DEFAULT_SAVING_PERCENT, fullestPair, realTrip, SAVING_PERCENTS, TIME_VALUES, TRAVEL, type SplitPart, type SplitPlan } from '../lib/split'
import { formatEur, formatKm, formatPercent, plural } from '../lib/format'
import type { Store, StoreBasket, TravelMode, TravelResponse } from '../api'
import { useAsync } from '../lib/useAsync'
import { Segments } from './RangeChoice'
import { ChainName, Price } from './bits'

/** "Buy it in two stores": what that saves, and what it costs in distance and time. */
export function SplitCard({ baskets, names }: { baskets: StoreBasket[]; names: Map<string, string> }) {
  const { data, setTimeValue, setSettings } = useApp()
  const near = useNear()
  const id = useId()
  const rate = data?.settings.timeValue ?? 0
  if (!near) return null
  const percent = data?.settings.splitPercent ?? DEFAULT_SAVING_PERCENT
  const mode = data?.settings.travelMode ?? 'car'
  const single = baskets.find((b) => b.complete)?.store ?? null
  const plan = bestSplit(baskets, near, rate, percent, mode)
  // Not worth it by the person's own rules, but there is something to save: keep the choices visible.
  const free = plan ?? bestSplit(baskets, near)
  const share = (p: NonNullable<typeof plan>) => (p.saving === null ? 0 : (p.saving / (p.total + p.saving)) * 100)
  if (!free) return <PairCard baskets={baskets} names={names} />

  return (
    <section aria-labelledby={`${id}-h`} aria-live="off" className="band">
      <h2 id={`${id}-h`} className="h-part">
        {free.saving === null ? 'Sve možete kupiti u dvije trgovine' : 'Isplati li se ići u dvije trgovine?'}
      </h2>
      {plan ? (
        <>
          <p className="mt-1">
            {plan.saving !== null ? (
              <>
                Ukupno <Price amount={plan.total} />, to je <strong>{formatEur(plan.saving)} manje</strong> ({formatPercent(share(plan))}) nego u jednoj trgovini.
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
          <RealTime key={`${mode} ${plan.parts.map((p) => p.store.id).join()} ${single?.id}`} plan={plan} single={single} mode={mode} rate={rate} />
          <Parts parts={plan.parts} names={names} />
        </>
      ) : (
        <p className="mt-1">
          {share(free) < percent
            ? `Ne: uštedjeli biste samo ${formatEur(free.saving ?? 0)} (${formatPercent(share(free))}).`
            : 'Ne isplati se: put u drugu trgovinu stoji vas više vremena nego što biste uštedjeli.'}
        </p>
      )}
      <Segments legend="Kako idete u kupnju" options={MODES} value={mode} onChange={(travelMode) => setSettings({ travelMode })} />
      <label htmlFor={`${id}-p`} className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 text-sm font-semibold">
        Predloži drugu trgovinu kad uštedim
        <select
          id={`${id}-p`}
          value={percent}
          onChange={(e) => setSettings({ splitPercent: Number(e.target.value) })}
          className="min-h-12 grow rounded-lg border-2 border-ink bg-card px-3 font-normal"
        >
          {SAVING_PERCENTS.map((v) => (
            <option key={v} value={v}>
              {v === 0 ? 'Bilo koliko' : `Barem ${v} %`}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={`${id}-t`} className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 text-sm font-semibold">
        Koliko vam vrijedi sat vremena?
        <select
          id={`${id}-t`}
          value={rate}
          onChange={(e) => setTimeValue(Number(e.target.value))}
          className="min-h-12 grow rounded-lg border-2 border-ink bg-card px-3 font-normal"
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

const MODES = (Object.keys(TRAVEL) as TravelMode[]).map((value) => ({ value, label: TRAVEL[value].label }))

/** The real way by streets, on request: the places go to a free map server, so only when asked. */
function RealTime({ plan, single, mode, rate }: { plan: SplitPlan; single: Store | null; mode: TravelMode; rate: number }) {
  const { api } = useApp()
  const near = useNear()
  const [asked, setAsked] = useState(false)
  const real = single && single.location_precision !== 'town' ? single : null
  const state = useAsync<TravelResponse>(
    asked && near ? (s) => api.travel({ mode, from: { lat: near.lat, lon: near.lon }, to: [...plan.parts.map((p) => p.store), ...(real ? [real] : [])].map(({ lat, lon }) => ({ lat, lon })) }, s) : null,
    [asked],
  )
  if (!asked)
    return (
      <button type="button" onClick={() => setAsked(true)} className="mt-1 min-h-11 font-semibold text-sea underline underline-offset-4">
        Izračunaj stvarno vrijeme puta
      </button>
    )
  if (state.status === 'error')
    return (
      <p role="alert" className="mt-2 text-miss">
        {state.message}
      </p>
    )
  if (state.status !== 'done') return <p className="mt-2 text-ink-soft">Računam put…</p>
  const trip = realTrip(state.value)
  if (!trip) return <p className="mt-2 text-ink-soft">Za ove trgovine nismo našli put.</p>
  const left = plan.saving === null ? null : plan.saving - (trip.extraMinutes / 60) * rate
  return (
    <p role="status" className="mt-2">
      <strong>Cestom:</strong> {formatKm(trip.extraKm)} i {trip.extraMinutes} {plural(trip.extraMinutes, 'minuta', 'minute', 'minuta')} više, bez gužve u prometu.
      {rate > 0 && left !== null && <> {left > 0 ? `Kad odbijemo vaše vrijeme, ostaje oko ${formatEur(left)}.` : 'S vašom vrijednošću vremena to se ne isplati.'}</>}
      <span className="block text-sm text-ink-soft">
        Put:{' '}
        <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener noreferrer" className="underline">
          OSRM, FOSSGIS
        </a>
        , podaci{' '}
        <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener noreferrer" className="underline">
          OpenStreetMap
        </a>
      </span>
    </p>
  )
}

function Parts({ parts, names }: { parts: SplitPart[]; names: Map<string, string> }) {
  return (
    <ol className="mt-3 flex flex-col gap-3">
      {parts.map((p) => (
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
  )
}

/** Nothing nearby, not even two stores, has the whole list: the two that come closest to it. */
function PairCard({ baskets, names }: { baskets: StoreBasket[]; names: Map<string, string> }) {
  const near = useNear()
  const id = useId()
  const pair = near && fullestPair(baskets, near)
  if (!pair) return null
  const bought = pair.parts[0].keys.length + pair.parts[1].keys.length
  const left = pair.missing.length
  return (
    <section aria-labelledby={`${id}-p`} className="band">
      <h2 id={`${id}-p`} className="h-part">
        U dvije trgovine {bought} od {bought + left}
      </h2>
      <p className="mt-1">
        Ove dvije zajedno imaju najviše s vašeg popisa. Za tih {bought} platit ćete <Price amount={pair.total} />.
      </p>
      <Parts parts={pair.parts} names={names} />
      <p className="mt-3 border-t border-line pt-3">
        <strong className="text-miss">
          {left === 1 ? 'Nema ni u jednoj:' : 'Nema ih ni u jednoj:'}
        </strong>{' '}
        {pair.missing.map((k) => names.get(k) ?? 'nepoznat proizvod').join(', ')}
      </p>
    </section>
  )
}
