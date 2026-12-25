import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useApp } from '../state/AppState'
import { parseAmount, todayIso } from '../lib/spending'
import { sizeNote } from '../lib/format'
import { PageTitle } from '../components/bits'
import { newId } from '../storage/profileStore'
import type { ListItem } from '../lib/basket'

/** The list while walking through the shop: one big row per product, a tap ticks it off. */
export default function InShopPage() {
  const { data, setItemDone } = useApp()
  const items = data?.list.items ?? []
  const left = items.filter((i) => !i.done)
  const done = items.filter((i) => i.done)
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link to="/kosarica" className="-ml-1 flex min-h-11 items-center gap-1 self-start font-semibold text-sea">
          <span aria-hidden="true">‹</span> Košarica
        </Link>
        <PageTitle>{data?.list.name ?? 'Popis'}</PageTitle>
        <p role="status" className="mt-2 text-lg text-ink-soft">
          {items.length === 0 ? 'Popis je prazan.' : left.length === 0 ? 'Sve je u kolicima.' : `U kolicima ${done.length} od ${items.length}.`}
        </p>
      </div>
      {left.length > 0 && <Rows items={left} onTick={(k) => setItemDone(k, true)} label="Još kupiti" />}
      {done.length > 0 && <Rows items={done} onTick={(k) => setItemDone(k, false)} label="U kolicima" ticked />}
      {done.length > 0 && <Finish all={left.length === 0} />}
    </div>
  )
}

function Rows({ items, onTick, label, ticked = false }: { items: ListItem[]; onTick: (key: string) => void; label: string; ticked?: boolean }) {
  return (
    <section aria-label={label}>
      {ticked && <h2 className="h-part mb-2">U kolicima</h2>}
      <ul className="band-list divide-y divide-line">
        {items.map((i) => (
          <li key={i.key}>
            <label className="flex min-h-16 cursor-pointer items-center gap-4 px-4 py-2 hover:bg-sea-wash">
              <input type="checkbox" checked={ticked} onChange={() => onTick(i.key)} className="size-7 shrink-0 accent-sea" />
              <span className={`min-w-0 flex-1 text-lg leading-snug ${ticked ? 'text-ink-soft line-through' : 'font-semibold'}`}>
                {i.name}
                <span className="font-normal">{sizeNote(i.name, i.size)}</span>
              </span>
              <span className={`num text-xl font-bold ${ticked ? 'text-ink-soft' : ''}`}>
                <span className="sr-only">količina </span>
                {i.qty}
                <span aria-hidden="true">×</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Finish({ all }: { all: boolean }) {
  const { setSettings, resetDone, replaceList, data, meta } = useApp()
  const navigate = useNavigate()
  const [amount, setAmount] = useState('')
  const [where, setWhere] = useState('')
  const [error, setError] = useState<string | null>(null)

  function finish(e: React.FormEvent) {
    e.preventDefault()
    const n = amount.trim() ? parseAmount(amount) : 0
    if (n == null) {
      setError('Upišite iznos s računa, npr. 23,40, ili ostavite prazno.')
      return
    }
    if (n) setSettings((s) => ({ spending: [{ id: newId('buy'), date: todayIso(), amount: n, where: where || 'Ostalo' }, ...(s.spending ?? [])].slice(0, 1000) }))
    if (all) resetDone()
    else replaceList((data?.list.items ?? []).filter((i) => !i.done))
    navigate('/kosarica')
  }
  return (
    <form onSubmit={finish} aria-labelledby="fin-h" className="band flex flex-col gap-3">
      <h2 id="fin-h" className="h-part">
        Gotova kupnja?
      </h2>
      <p className="-mt-1 text-ink-soft">
        {all ? 'Popis ostaje spremljen za sljedeći put.' : 'Kupljeno mičemo s popisa, a ostalo ostaje.'} Ako upišete iznos s računa, dodat ćemo ga u potrošnju.
      </p>
      <div className="flex gap-2.5">
        <label className="w-2/5 font-semibold">
          Iznos u eurima
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="num mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal" />
        </label>
        <label className="min-w-0 grow font-semibold">
          Trgovina
          <select value={where} onChange={(e) => setWhere(e.target.value)} className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal">
            <option value="">Odaberite</option>
            {meta?.chains.map((c) => (
              <option key={c.code} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <p role="alert" className="text-miss">
          {error}
        </p>
      )}
      <button type="submit" className="min-h-13 rounded-lg bg-sea px-4 text-lg font-bold text-white hover:bg-sea-dark">
        Završi kupnju
      </button>
    </form>
  )
}
