import { useId, useState } from 'react'
import { Link } from 'react-router'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatChange, formatDateLong, formatDateShort, formatEur, formatPercent, formatSize, plural, sizeNote } from '../lib/format'
import type { HistoryDays, PriceMover, TrendsResponse } from '../api'
import { ChainName, ErrorNote, PageTitle, Spinner } from '../components/bits'
import { RangeChoice } from '../components/RangeChoice'

/** How regular food prices move: together, by department, by chain, and what moved the most. */
export default function TrendsPage() {
  const { api } = useApp()
  const [days, setDays] = useState<HistoryDays>(90)
  const [tries, setTries] = useState(0)
  const state = useAsync((s) => api.trends(days, s), [days, tries])
  return (
    <div className="flex flex-col gap-6">
      <div>
        <PageTitle>Kretanje cijena</PageTitle>
        <p className="mt-2 text-ink-soft">Redovne cijene hrane i pića u svim lancima, bez akcija.</p>
        {/* Longer periods are on the page "Cijene kroz godine", counted in a way that holds over years. */}
        <RangeChoice days={days} onChange={setDays} most={90} />
        <Link to="/inflacija" className="mt-2 inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
          Cijene od svibnja 2025., obala i unutrašnjost
        </Link>
      </div>
      {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Učitavam kretanje cijena…" />}
      {state.status === 'done' && (state.value.from && state.value.until ? <Trend t={state.value} from={state.value.from} until={state.value.until} /> : <p>Još nema dovoljno podataka.</p>)}
    </div>
  )
}

/** "poskupjela 1,4 %" and so on; less than 0.05 % is no change. */
function said(change: number): string {
  if (Math.abs(change) < 0.05) return 'U prosjeku je cijena hrane i pića ista'
  return `Hrana i piće u prosjeku su ${change > 0 ? 'poskupjeli' : 'pojeftinili'} ${formatPercent(change)}`
}

function Trend({ t, from, until }: { t: TrendsResponse; from: string; until: string }) {
  const summary = `${said(t.change ?? 0)} od ${formatDateLong(from)} do ${formatDateLong(until)}`
  return (
    <>
      <section aria-labelledby="all-h" className="band">
        <h2 id="all-h" className="h-part">
          Sve zajedno
        </h2>
        <p className="mt-1 text-lg">{summary}</p>
        <div role="img" aria-label={`Grafikon prosječne promjene cijena. ${summary}`} className="stay-light mt-3 h-52 w-full rounded-lg bg-white">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={t.points} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
              <CartesianGrid stroke="#d3dce3" vertical={false} />
              <ReferenceLine y={0} stroke="#4a5d70" />
              <XAxis dataKey="date" tickFormatter={formatDateShort} tick={{ fontSize: 12, fill: '#4a5d70' }} minTickGap={28} tickLine={false} axisLine={false} />
              <YAxis domain={[(low: number) => Math.min(low, -0.5), (high: number) => Math.max(high, 0.5)]} tickFormatter={(v: number) => formatChange(v)} tick={{ fontSize: 12, fill: '#4a5d70' }} tickLine={false} axisLine={false} width={62} />
              <Tooltip formatter={(v) => [formatChange(Number(v)), 'Promjena']} labelFormatter={(d) => formatDateLong(String(d))} contentStyle={{ borderRadius: 10, border: '1px solid #d3dce3', fontSize: 14 }} />
              <Line type="stepAfter" dataKey="change" stroke="#0a6c80" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <details className="mt-3">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-sea">Kako računamo</summary>
          <p>
            Svaki dan gledamo koliko su se promijenile cijene istih proizvoda u istom lancu. Svaki odjel vrijedi jednako, a veći lanci više od manjih. Novi i ukinuti proizvodi ne ulaze u
            prosjek. To nije službena inflacija jer ne znamo koliko čega ljudi kupuju.
          </p>
        </details>
      </section>

      <Changes title="Po odjelima" rows={t.departments.map((d) => ({ key: d.name, name: d.name, label: d.name, change: d.change }))} />
      <Changes
        title="Po lancima"
        rows={t.chains.map((c) => ({
          key: c.chain,
          name: <ChainName code={c.chain} name={c.chain_name} />,
          label: c.chain_name,
          change: c.change,
          note: c.from > from ? `od ${formatDateLong(c.from)}` : undefined,
        }))}
      />
      <Movers title="Najviše poskupjelo" list={t.up} />
      <Movers title="Najviše pojeftinilo" list={t.down} />
    </>
  )
}

export function Changes({ title, rows }: { title: string; rows: { key: string; name: React.ReactNode; label: string; change: number; note?: string }[] }) {
  const id = useId()
  const most = Math.max(0.1, ...rows.map((r) => Math.abs(r.change)))
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="h-part mb-2">
        {title}
      </h2>
      <ul className="band-list divide-y divide-line">
        {rows.map((r) => (
          <li key={r.key} className="px-4 py-2">
            <div className="flex items-baseline justify-between gap-3">
              <span>
                {r.name}
                {r.note && <span className="block text-sm text-ink-soft">{r.note}</span>}
              </span>
              <span className="num whitespace-nowrap font-bold">{formatChange(r.change)}</span>
            </div>
            <span aria-hidden="true" className="mt-1.5 flex h-1.5">
              <span className="flex w-1/2 justify-end">{r.change < 0 && <span className="h-full rounded-l bg-ok" style={{ width: `${(-r.change / most) * 100}%` }} />}</span>
              <span className="w-1/2 border-l border-ink-soft">{r.change > 0 && <span className="block h-full rounded-r bg-miss" style={{ width: `${(r.change / most) * 100}%` }} />}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const FIRST = 10

function Movers({ title, list }: { title: string; list: PriceMover[] }) {
  const id = useId()
  const [all, setAll] = useState(false)
  if (!list.length) return null
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="h-part">
        {title}
      </h2>
      <p className="mb-2 text-sm text-ink-soft">Redovna cijena u zadnjih 30 dana, proizvodi iz barem 3 lanca.</p>
      <ul className="band-list divide-y divide-line">
        {(all ? list : list.slice(0, FIRST)).map((p) => (
          <li key={p.key}>
            <Link to={`/proizvod/${encodeURIComponent(p.key)}`} className="flex min-h-16 items-center justify-between gap-3 px-4 py-2 hover:bg-sea-wash focus-visible:-outline-offset-4">
              <span>
                <span className="block font-semibold leading-tight">
                  {p.name}
                  <span className="font-normal">{sizeNote(p.name, formatSize(p.quantity, p.unit))}</span>
                </span>
                <span className="block text-sm text-ink-soft">
                  {formatEur(p.new_price)}, prije {formatEur(p.old_price)}, {p.chains} {plural(p.chains, 'lanac', 'lanca', 'lanaca')}
                </span>
              </span>
              <span className="num whitespace-nowrap text-lg font-bold">{formatChange(p.change)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {!all && list.length > FIRST && (
        <button type="button" onClick={() => setAll(true)} className="mt-2 min-h-12 w-full rounded-lg border-2 border-sea font-semibold text-sea">
          Prikaži još {list.length - FIRST}
        </button>
      )}
    </section>
  )
}
