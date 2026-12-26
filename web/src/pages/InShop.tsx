import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { parseAmount, todayIso } from '../lib/spending'
import { sizeNote } from '../lib/format'
import { PageTitle } from '../components/bits'
import { newId } from '../storage/profileStore'
import { isFree, type ListItem } from '../lib/basket'
import { byDepartment } from '../lib/departments'
import { AddFree } from '../components/AddFree'

/** The list while walking through the shop: by department, one big row per item, a tap ticks it off. */
export default function InShopPage() {
  const { data, setItemDone } = useApp()
  const items = data?.list.items ?? []
  const left = items.filter((i) => !i.done)
  const done = items.filter((i) => i.done)
  const departments = byDepartment(left)
  const awake = useScreenAwake(left.length > 0)
  useMissingCategories(items)

  /** The ticked row moves down the page, so the focus goes to its neighbour and not nowhere. */
  function tick(key: string, box: HTMLInputElement) {
    const boxes = [...document.querySelectorAll<HTMLInputElement>('input[data-left]')]
    const at = boxes.indexOf(box)
    ;(boxes[at + 1] ?? boxes[at - 1])?.focus({ preventScroll: true })
    setItemDone(key, true)
  }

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
        {items.length > 0 && (
          <div aria-hidden="true" className="mt-2 h-2.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-sea transition-[width]" style={{ width: `${(done.length / items.length) * 100}%` }} />
          </div>
        )}
        {awake && <p className="mt-2 text-sm text-ink-soft">Ekran ostaje upaljen dok kupujete.</p>}
      </div>
      {departments.map((d) => (
        <Rows key={d.name} items={d.items} onTick={tick} label={d.name} />
      ))}
      <AddFree />
      {done.length > 0 && <Rows items={done} onTick={(k) => setItemDone(k, false)} label="U kolicima" ticked />}
      {done.length > 0 && <Finish all={left.length === 0} />}
    </div>
  )
}

/** Ask once a visit for the departments of products that were put on the list without one. */
function useMissingCategories(items: ListItem[]) {
  const { api, setCategories } = useApp()
  const near = useNear()
  const asked = useRef(false)
  useEffect(() => {
    const keys = items.filter((i) => !isFree(i) && !i.category).map((i) => i.key)
    if (asked.current || !near || !keys.length) return
    asked.current = true
    api
      .products(keys, { lat: near.lat, lon: near.lon, radius_km: near.radius_km })
      .then(({ products }) => {
        const found = new Map<string, string>()
        for (const p of products) if (p.category) for (const k of [p.key, p.asked]) if (k) found.set(k, p.category)
        if (found.size) setCategories(found)
      })
      .catch(() => {}) // without a connection the name decides
  }, [api, items, near, setCategories])
}

/** Keeps the screen on while the page is open, where the phone allows it. True while it does. */
function useScreenAwake(wanted: boolean): boolean {
  const [awake, setAwake] = useState(false)
  useEffect(() => {
    if (!wanted || !('wakeLock' in navigator)) return
    let open = true
    let lock: WakeLockSentinel | null = null
    async function ask() {
      if (!open || lock || document.visibilityState !== 'visible') return
      try {
        const got = await navigator.wakeLock.request('screen')
        if (!open || lock) return void got.release().catch(() => {})
        lock = got
        setAwake(true)
        // The phone takes it back when the app goes to the background.
        got.addEventListener('release', () => {
          if (lock !== got) return
          lock = null
          setAwake(false)
        })
      } catch {
        // Refused, for example on a low battery: the screen turns off as usual.
      }
    }
    void ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      open = false
      document.removeEventListener('visibilitychange', ask)
      const held = lock
      lock = null
      held?.release().catch(() => {})
      setAwake(false)
    }
  }, [wanted])
  return awake
}

function Rows({ items, onTick, label, ticked = false }: { items: ListItem[]; onTick: (key: string, box: HTMLInputElement) => void; label: string; ticked?: boolean }) {
  return (
    <section aria-label={label}>
      <h2 className="h-part mb-2">{label}</h2>
      <ul className="band-list divide-y divide-line">
        {items.map((i) => (
          <li key={i.key}>
            <label className="flex min-h-16 cursor-pointer items-center gap-4 px-4 py-2 hover:bg-sea-wash">
              <input
                type="checkbox"
                checked={ticked}
                data-left={ticked ? undefined : ''}
                onChange={(e) => onTick(i.key, e.currentTarget)}
                className="size-7 shrink-0 accent-sea"
              />
              <span className={`min-w-0 flex-1 break-words text-lg leading-snug ${ticked ? 'text-ink-soft line-through' : 'font-semibold'}`}>
                {i.name}
                <span className="font-normal">{sizeNote(i.name, i.size)}</span>
                {i.match === 'similar' && <span className="block text-base font-normal">ili sličan</span>}
                {isFree(i) && <span className="block text-sm font-normal text-ink-soft">bez cijene</span>}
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
