import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { changeBetween, periods, seasons, seriesOf } from '../lib/priceIndex'
import { formatChange, formatDateLong, formatPercent } from '../lib/format'
import type { PriceIndexResponse, PriceRegion } from '../api'
import { ChainName, ErrorNote, PageTitle, Spinner } from '../components/bits'
import { Segments } from '../components/RangeChoice'
import { Changes } from './Trends'

/** Food prices since the first published lists: any period, the coast and inland, the tourist season. */
export default function InflationPage() {
  const { api } = useApp()
  const [tries, setTries] = useState(0)
  const state = useAsync((s) => api.priceIndex(s), [tries])
  return (
    <div className="flex flex-col gap-6">
      <div>
        <PageTitle>Cijene kroz godine</PageTitle>
        <p className="mt-2 text-ink-soft">Redovne cijene hrane i pića u velikim lancima otkad objavljuju cjenike, dva dana u mjesecu.</p>
      </div>
      {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Učitavam cijene…" />}
      {state.status === 'done' && (state.value.days.length > 1 ? <Years t={state.value} /> : <p>Podaci se još skupljaju.</p>)}
    </div>
  )
}

const REGIONS: { value: PriceRegion; label: string; line: { stroke: string; strokeWidth: number; strokeDasharray?: string } }[] = [
  { value: 'all', label: 'Cijela Hrvatska', line: { stroke: '#102a43', strokeWidth: 3 } },
  { value: 'coast', label: 'Obala', line: { stroke: '#0a6c80', strokeWidth: 2.5, strokeDasharray: '7 4' } },
  { value: 'inland', label: 'Unutrašnjost', line: { stroke: '#b42318', strokeWidth: 2, strokeDasharray: '2 3' } },
]
const monthYear = (d: string) => `${Number(d.slice(5, 7))}. ${d.slice(2, 4)}.`

function Years({ t }: { t: PriceIndexResponse }) {
  const { days } = t
  const choices = periods(days)
  const [span, setSpan] = useState({ from: 0, to: days.length - 1 })
  const [region, setRegion] = useState<PriceRegion>('all')
  const { from, to } = span
  const preset = choices.find((c) => c.from === from && c.to === to)?.value ?? ''
  const total = seriesOf(t, region, 'all')[0]
  const change = total ? changeBetween(total.values, from, to) : null
  const where = { all: 'u cijeloj Hrvatskoj', coast: 'na obali', inland: 'u unutrašnjosti', gap: '' }[region]
  const points = days.slice(from, to + 1).map((day, i) => ({
    day,
    ...Object.fromEntries(REGIONS.map((r) => [r.value, changeBetween(seriesOf(t, r.value, 'all')[0]?.values ?? [], from, from + i)])),
  }))
  const summary =
    change === null
      ? 'Za to razdoblje nemamo podatke.'
      : `Hrana i piće ${where} ${Math.abs(change) < 0.05 ? 'u prosjeku stoje isto' : `u prosjeku su ${change > 0 ? 'poskupjeli' : 'pojeftinili'} ${formatPercent(Math.abs(change))}`} od ${formatDateLong(days[from])} do ${formatDateLong(days[to])}.`
  const rows = (kind: 'department' | 'chain') =>
    seriesOf(t, region, kind)
      .map((s) => ({ key: s.name, label: s.chain_name ?? s.name, name: s.chain_name ? <ChainName code={s.name} name={s.chain_name} /> : s.name, change: changeBetween(s.values, from, to) }))
      .filter((r): r is typeof r & { change: number } => r.change !== null)
      .sort((a, b) => b.change - a.change)
  const missing = seriesOf(t, region, 'chain').filter((s) => changeBetween(s.values, from, to) === null)
  return (
    <>
      <section aria-labelledby="yr-h" className="band">
        <h2 id="yr-h" className="h-part">
          Koliko je poskupjelo
        </h2>
        <Segments
          legend="Razdoblje"
          options={choices}
          value={preset}
          onChange={(v) => {
            const c = choices.find((x) => x.value === v)!
            setSpan({ from: c.from, to: c.to })
          }}
        />
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <DaySelect label="Od" days={days} value={from} allowed={(i) => i < to} onChange={(i) => setSpan({ from: i, to })} />
          <DaySelect label="Do" days={days} value={to} allowed={(i) => i > from} onChange={(i) => setSpan({ from, to: i })} />
        </div>
        <Segments legend="Gdje" options={REGIONS} value={region} onChange={setRegion} />
        <p role="status" className="mt-3 text-lg">
          {summary}
        </p>
        <div role="img" aria-label={`Grafikon promjene cijena u cijeloj Hrvatskoj, na obali i u unutrašnjosti. ${summary}`} className="stay-light mt-3 h-60 w-full rounded-lg bg-white">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
              <CartesianGrid stroke="#d3dce3" vertical={false} />
              <Summers days={days.slice(from, to + 1)} />
              <ReferenceLine y={0} stroke="#4a5d70" />
              <XAxis dataKey="day" tickFormatter={monthYear} tick={{ fontSize: 12, fill: '#4a5d70' }} minTickGap={24} tickLine={false} axisLine={false} />
              <YAxis domain={[(low: number) => Math.min(low, -0.5), (high: number) => Math.max(high, 0.5)]} tickFormatter={(v: number) => formatChange(v)} tick={{ fontSize: 12, fill: '#4a5d70' }} tickLine={false} axisLine={false} width={62} />
              <Tooltip
                formatter={(v, k) => [formatChange(Number(v)), REGIONS.find((r) => r.value === k)?.label ?? '']}
                labelFormatter={(d) => formatDateLong(String(d))}
                contentStyle={{ borderRadius: 10, border: '1px solid #d3dce3', fontSize: 14, color: '#102a43' }}
              />
              {REGIONS.map((r) => (
                <Line key={r.value} dataKey={r.value} {...r.line} dot={false} connectNulls isAnimationActive={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <ul aria-hidden="true" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {REGIONS.map((r) => (
            <li key={r.value} className="flex items-center gap-1.5">
              <svg width="26" height="6" className="stay-light rounded bg-white">
                <line x1="0" y1="3" x2="26" y2="3" {...r.line} />
              </svg>
              {r.label}
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-5 bg-tag/50" /> srpanj i kolovoz
          </li>
        </ul>
        <details className="mt-3">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-sea">Kako računamo</summary>
          <p>
            Prvog i šesnaestog u mjesecu uspoređujemo redovne cijene istih proizvoda u istom lancu, u do 12 trgovina na obali i do 12 u unutrašnjosti. Obala su sve trgovine s poštanskim brojem
            primorskih županija. Akcije se ne računaju. To nije službena inflacija jer ne znamo koliko čega ljudi kupuju.
          </p>
        </details>
      </section>

      <Coast t={t} />

      {rows('department').length > 0 && <Changes title="Po odjelima" rows={rows('department')} />}
      {rows('chain').length > 0 && <Changes title="Po lancima" rows={rows('chain')} />}
      {missing.length > 0 && <p className="-mt-3 text-sm text-ink-soft">Za cijelo to razdoblje nemamo cijene lanaca: {missing.map((s) => s.chain_name ?? s.name).join(', ')}.</p>}
    </>
  )
}

/** July and August behind the lines. */
function Summers({ days }: { days: string[] }) {
  const years = [...new Set(days.map((d) => d.slice(0, 4)))]
  return (
    <>
      {years.map((y) => {
        const of = days.filter((d) => d >= `${y}-07-01` && d <= `${y}-09-01`)
        return of.length > 1 ? <ReferenceArea key={y} x1={of[0]} x2={of[of.length - 1]} fill="#ffd23f" fillOpacity={0.3} /> : null
      })}
    </>
  )
}

function DaySelect({ label, days, value, allowed, onChange }: { label: string; days: string[]; value: number; allowed: (i: number) => boolean; onChange: (i: number) => void }) {
  return (
    <label className="min-w-0 font-semibold">
      {label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-2 font-normal">
        {days.map((d, i) => (allowed(i) ? (
          <option key={d} value={i}>
            {formatDateLong(d)}
          </option>
        ) : null))}
      </select>
    </label>
  )
}

/** The same product of the same chain, on the coast and inland. */
function Coast({ t }: { t: PriceIndexResponse }) {
  const gap = seriesOf(t, 'gap', 'all')[0]
  if (!gap) return null
  const years = seasons(t.days, gap.values)
  const last = gap.values.findLastIndex((v) => v !== null)
  const percent = (v: number) => (Math.exp(v) - 1) * 100
  const chains = seriesOf(t, 'gap', 'chain')
    .map((s) => ({ s, top: seasons(t.days, s.values).at(-1) }))
    .filter((x) => x.top)
    .sort((a, b) => b.top!.summer - a.top!.summer)
  return (
    <section aria-labelledby="sea-h" className="band">
      <h2 id="sea-h" className="h-part">
        Obala i turistička sezona
      </h2>
      <p className="mt-1">Koliko je isti proizvod u istom lancu skuplji na obali nego u unutrašnjosti.</p>
      <dl className="mt-3 divide-y divide-line border-y border-line">
        {years.map((y) => (
          <div key={y.year} className="py-2">
            <dt className="font-semibold">Ljeto {y.year}.</dt>
            <dd>
              Srpanj i kolovoz: <strong className="num">{formatChange(y.summer)}</strong>
              {y.rest !== null && (
                <>
                  , ostatak godine: <span className="num">{formatChange(y.rest)}</span>
                </>
              )}
            </dd>
          </div>
        ))}
        {last >= 0 && (
          <div className="py-2">
            <dt className="font-semibold">{formatDateLong(t.days[last])}</dt>
            <dd>
              Obala: <strong className="num">{formatChange(percent(gap.values[last]!))}</strong>
            </dd>
          </div>
        )}
      </dl>
      {chains.length > 0 && (
        <>
          <h3 className="mt-3 font-semibold">Ljeto {chains[0].top!.year}. po lancima</h3>
          <ul className="mt-1">
            {chains.map(({ s, top }) => (
              <li key={s.name} className="flex justify-between gap-3 py-0.5">
                <ChainName code={s.name} name={s.chain_name ?? s.name} />
                <span className="num font-semibold">{formatChange(top!.summer)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
