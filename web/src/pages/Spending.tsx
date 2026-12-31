import { useState } from 'react'
import { Link } from 'react-router'
import { useApp } from '../state/AppState'
import { byMonth, byShop, byYear, parseAmount, todayIso, yearsOf } from '../lib/spending'
import { formatDateLong, formatEur, plural } from '../lib/format'
import { PageTitle } from '../components/bits'
import { DeleteButton } from '../components/DeleteButton'
import { Segments } from '../components/RangeChoice'
import { newId } from '../storage/profileStore'

const MONTHS = ['Siječanj', 'Veljača', 'Ožujak', 'Travanj', 'Svibanj', 'Lipanj', 'Srpanj', 'Kolovoz', 'Rujan', 'Listopad', 'Studeni', 'Prosinac']
const monthName = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}.`

/** What the person spent, month by month, against their own budget. Kept only on the device. */
export default function SpendingPage() {
  const { data, setSettings } = useApp()
  const today = todayIso()
  const list = data?.settings.spending ?? []
  const budget = data?.settings.budget ?? 0
  const months = byMonth(list, today)
  const now = months[0]
  const shops = byShop(list, now.month)
  const years = yearsOf(list, today)
  const [view, setView] = useState('')
  const year = years.includes(view) ? byYear(list, view, today) : null
  const shown = year ? year.months : months
  const yearShops = year ? byShop(list, year.year) : []
  const most = Math.max(1, ...shown.map((m) => m.total))
  const left = budget - now.total

  const [amount, setAmount] = useState('')
  const [where, setWhere] = useState('')
  const [date, setDate] = useState(today)
  const [error, setError] = useState<string | null>(null)
  const [limit, setLimit] = useState(budget ? String(budget).replace('.', ',') : '')
  const [saved, setSaved] = useState('')
  const [plan, setPlan] = useState<{ text: string; bad?: boolean }>({ text: '' })

  function add(e: React.FormEvent) {
    e.preventDefault()
    const n = parseAmount(amount)
    if (n == null) {
      setError('Upišite iznos s računa, npr. 23,40.')
      return
    }
    setSettings((s) => ({ spending: [{ id: newId('buy'), date: date || today, amount: n, where: where.trim() || 'Ostalo' }, ...(s.spending ?? [])].slice(0, 5000) }))
    setAmount('')
    setError(null)
    setSaved(`Spremljeno: ${formatEur(n)}.`)
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <PageTitle>Potrošnja</PageTitle>
        <p className="mt-2 text-ink-soft">Upišite iznos s računa i pratite mjesec. Spremljeno je samo na ovom uređaju.</p>
      </div>

      <section aria-labelledby="now-h" className="band">
        <h2 id="now-h" className="h-part">
          {monthName(now.month)}
        </h2>
        <p className="mt-1 text-xl">
          Potrošeno <strong className="num">{formatEur(now.total)}</strong>
          {budget > 0 && (
            <>
              {' '}
              od <span className="num">{formatEur(budget)}</span>
            </>
          )}
        </p>
        {budget > 0 && (
          <>
            <div aria-hidden="true" className="mt-2 h-3 overflow-hidden rounded-full bg-line">
              <div className={`h-full ${left < 0 ? 'bg-miss' : 'bg-sea'}`} style={{ width: `${Math.min(100, (now.total / budget) * 100)}%` }} />
            </div>
            <p className={`mt-1 font-semibold ${left < 0 ? 'text-miss' : 'text-ok'}`}>{left < 0 ? `${formatEur(-left)} iznad plana` : `Ostaje ${formatEur(left)}`}</p>
          </>
        )}
        {shops.length > 1 && (
          <ul className="mt-3 border-t border-line pt-2">
            {shops.slice(0, 6).map((s) => (
              <li key={s.where} className="flex justify-between gap-3 py-0.5">
                <span className="min-w-0 break-words">{s.where}</span>
                <span className="num shrink-0 font-semibold">{formatEur(s.total)}</span>
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-4 flex items-end gap-2.5"
          onSubmit={(e) => {
            e.preventDefault()
            const n = limit.trim() ? parseAmount(limit) : 0
            if (n == null) return setPlan({ text: 'Upišite plan kao broj, npr. 300.', bad: true })
            setSettings({ budget: n })
            setPlan({ text: n ? `Mjesečni plan je ${formatEur(n)}.` : 'Mjesečni plan je uklonjen.' })
          }}
        >
          <label className="min-w-0 grow font-semibold">
            Mjesečni plan u eurima
            <input inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} className="num mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal" />
          </label>
          <button type="submit" className="min-h-12 rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
            Spremi plan
          </button>
        </form>
        <p role="status" className={plan.text ? `mt-1.5 ${plan.bad ? 'text-miss' : 'text-sm text-ink-soft'}` : 'sr-only'}>
          {plan.text}
        </p>
      </section>

      <Link to="/racun" className="flex min-h-12 items-center justify-center rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
        Slikaj račun
      </Link>

      <form onSubmit={add} aria-labelledby="add-buy-h" className="band flex flex-col gap-3">
        <h2 id="add-buy-h" className="h-part">
          Nova kupnja
        </h2>
        <div className="flex items-end gap-2.5">
          <label className="w-2/5 shrink-0 font-semibold">
            Iznos u eurima
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="num mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal" />
          </label>
          <label className="min-w-0 grow font-semibold">
            Datum
            <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal" />
          </label>
        </div>
        <label className="font-semibold">
          Trgovina
          <input value={where} onChange={(e) => setWhere(e.target.value)} list="shops" autoComplete="off" className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal" />
        </label>
        <ShopNames />
        {error && (
          <p role="alert" className="text-miss">
            {error}
          </p>
        )}
        <button type="submit" className="min-h-12 rounded-lg bg-sea px-4 font-semibold text-white hover:bg-sea-dark">
          Dodaj kupnju
        </button>
        <p role="status" className={saved ? 'text-sm text-ink-soft' : 'sr-only'}>
          {saved}
        </p>
      </form>

      {list.length > 0 && (
        <>
          <section aria-labelledby="mon-h" className="band">
            <h2 id="mon-h" className="h-part">
              Po mjesecima
            </h2>
            <Segments legend="Razdoblje" options={[{ value: '', label: '6 mjeseci' }, ...years.slice(0, 3).map((y) => ({ value: y, label: `${y}.` }))]} value={year ? view : ''} onChange={setView} />
            {year && (
              <p className="mt-3">
                U {year.year}. ukupno <strong className="num text-xl">{formatEur(year.total)}</strong>, prosječno <span className="num">{formatEur(year.average)}</span> na mjesec.
              </p>
            )}
            <ul className="mt-3 flex flex-col gap-1.5">
              {shown.map((m) => (
                <li key={m.month} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-2">
                  <span>{monthName(m.month)}</span>
                  <span aria-hidden="true" className="h-3 rounded-r bg-sea" style={{ width: `${(m.total / most) * 100}%` }} />
                  <span className="num text-right font-semibold">{formatEur(m.total)}</span>
                </li>
              ))}
            </ul>
            {yearShops.length > 1 && (
              <>
                <h3 className="mt-4 font-semibold">Gdje ste trošili {year?.year}.</h3>
                <ul className="mt-1 border-t border-line pt-2">
                  {yearShops.slice(0, 10).map((s) => (
                    <li key={s.where} className="flex justify-between gap-3 py-0.5">
                      <span className="min-w-0 break-words">{s.where}</span>
                      <span className="num shrink-0 font-semibold">{formatEur(s.total)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <section aria-labelledby="last-h">
            <h2 id="last-h" className="h-part mb-2">
              {list.length} {plural(list.length, 'kupnja', 'kupnje', 'kupnji')}
            </h2>
            <ul className="band-list divide-y divide-line">
              {[...list]
                .sort((a, b) => b.date.localeCompare(a.date))
                .slice(0, 50)
                .map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-end gap-x-3 px-4 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">{p.where}</span>
                      <span className="block text-sm text-ink-soft">{formatDateLong(p.date)}</span>
                    </span>
                    <span className="num font-semibold">{formatEur(p.amount)}</span>
                    <DeleteButton
                      className="text-sm"
                      what={`${p.where}, ${formatEur(p.amount)}`}
                      onDelete={() => setSettings((s) => ({ spending: (s.spending ?? []).filter((x) => x.id !== p.id) }))}
                    />
                  </li>
                ))}
            </ul>
            {list.length > 50 && <p className="mt-2 text-ink-soft">Prikazano je 50 najnovijih.</p>}
          </section>
        </>
      )}
    </div>
  )
}

function ShopNames() {
  const { meta } = useApp()
  return (
    <datalist id="shops">
      {meta?.chains.map((c) => <option key={c.code} value={c.name} />)}
    </datalist>
  )
}
