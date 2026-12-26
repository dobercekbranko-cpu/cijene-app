import { useId, useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatDateLong, formatDateShort, formatEur } from '../lib/format'
import type { HistoryDays, HistorySeries } from '../api'
import { ErrorNote, Spinner, chainColor } from './bits'

const RANGES: { days: HistoryDays; label: string }[] = [
  { days: 30, label: '30 dana' },
  { days: 90, label: '90 dana' },
  { days: 365, label: 'Godina' },
]

/** Lowest price per chain per day. A text summary goes with it for screen readers. */
export function HistoryChart({ productKey }: { productKey: string }) {
  const { api, meta } = useApp()
  const nameOf = (code: string) => meta?.chains.find((c) => c.code === code)?.name ?? code.charAt(0).toUpperCase() + code.slice(1)
  const [days, setDays] = useState<HistoryDays>(90)
  const name = useId()
  const [tries, setTries] = useState(0)
  const state = useAsync((s) => api.history(productKey, days, s), [productKey, days, tries])

  return (
    <section aria-labelledby="hist-h" className="band">
      <h2 id="hist-h" className="h-part">
        Kretanje cijene
      </h2>
      <p className="mt-1 text-sm text-ink-soft">Približno: najniža cijena u svakom lancu, po danu.</p>

      <fieldset className="mt-3">
        <legend className="sr-only">Razdoblje</legend>
        <div className="grid grid-cols-3 rounded-lg border-2 border-ink">
          {RANGES.map((r) => (
            <label
              key={r.days}
              className={`flex min-h-11 cursor-pointer items-center justify-center font-semibold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-sea ${
                days === r.days ? 'bg-ink text-white' : 'text-ink-soft'
              }`}
            >
              <input type="radio" name={name} value={r.days} checked={days === r.days} onChange={() => setDays(r.days)} className="sr-only" />
              {r.label}
            </label>
          ))}
        </div>
      </fieldset>

      {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Učitavam povijest cijena…" />}
      {state.status === 'done' && (
        <Chart
          series={cheapestNow(state.value.series)}
          all={state.value.series.length}
          days={days}
          nameOf={(c) => state.value.series.find((s) => s.chain === c)?.chain_name ?? nameOf(c)}
        />
      )}
    </section>
  )
}

const SHOWN = 6

/** With twenty chains the lines hide each other: draw the ones that are cheapest today. */
function cheapestNow(series: HistorySeries[]): HistorySeries[] {
  const now = (s: HistorySeries) => s.points[s.points.length - 1]?.min ?? Infinity
  return [...series].sort((a, b) => now(a) - now(b)).slice(0, SHOWN)
}

function Chart({ series, all, days, nameOf }: { series: HistorySeries[]; all: number; days: number; nameOf: (code: string) => string }) {
  const { rows, summary } = useMemo(() => {
    const byDate = new Map<string, Record<string, number | string>>()
    let low = { price: Infinity, chain: '', date: '' }
    let high = { price: -Infinity, chain: '', date: '' }
    for (const s of series) {
      for (const p of s.points) {
        const row = byDate.get(p.date) ?? { date: p.date }
        row[s.chain] = p.min
        byDate.set(p.date, row)
        if (p.min < low.price) low = { price: p.min, chain: s.chain, date: p.date }
        if (p.min > high.price) high = { price: p.min, chain: s.chain, date: p.date }
      }
    }
    const rows = [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)))
    const summary =
      low.chain === ''
        ? 'Nema podataka o povijesti cijena.'
        : `Približno: u zadnjih ${days} dana najniža cijena bila je ${formatEur(low.price)} u lancu ${nameOf(low.chain)} (${formatDateLong(low.date)}), a najviša ${formatEur(high.price)} u lancu ${nameOf(high.chain)}.`
    return { rows, summary }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, days])

  if (!rows.length) return <p className="py-4 text-ink-soft">{summary}</p>

  return (
    <>
      <p className="mt-3">
        {all > series.length && `Prikazano je ${series.length} lanaca koji su danas najjeftiniji. `}
        {summary}
      </p>
      <div role="img" aria-label={`Grafikon kretanja cijene, približno. ${summary}`} className="stay-light mt-2 h-56 w-full rounded-lg bg-white">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
            <CartesianGrid stroke="#d3dce3" vertical={false} />
            <XAxis dataKey="date" tickFormatter={formatDateShort} tick={{ fontSize: 12, fill: '#4a5d70' }} minTickGap={28} tickLine={false} axisLine={{ stroke: '#d3dce3' }} />
            <YAxis
              domain={['dataMin - 0.1', 'dataMax + 0.1']}
              tickFormatter={(v: number) => v.toFixed(2).replace('.', ',')}
              tick={{ fontSize: 12, fill: '#4a5d70' }}
              tickLine={false}
              axisLine={false}
              width={52}
            />
            <Tooltip
              formatter={(v, chain) => [formatEur(Number(v)), nameOf(String(chain))]}
              labelFormatter={(d) => formatDateLong(String(d))}
              contentStyle={{ borderRadius: 10, border: '1px solid #d3dce3', fontSize: 14 }}
            />
            {series.map((s) => (
              <Line key={s.chain} type="stepAfter" dataKey={s.chain} stroke={chainColor(s.chain)} strokeWidth={2.25} dot={false} isAnimationActive={false} connectNulls />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-hidden="true">
        {series.map((s) => (
          <li key={s.chain} className="flex items-center gap-1.5">
            <span className="inline-block h-1 w-4 rounded" style={{ background: chainColor(s.chain) }} />
            {nameOf(s.chain)}
          </li>
        ))}
      </ul>
    </>
  )
}
