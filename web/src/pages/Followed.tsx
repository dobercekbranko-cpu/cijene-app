import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatDateLong, formatEur } from '../lib/format'
import { parseAmount } from '../lib/spending'
import { AlertSwitch } from '../components/PriceAlerts'
import { ErrorNote, PageTitle, Spinner } from '../components/bits'
import { ProductRow } from '../components/ProductRow'
import { ComingSoon } from '../components/ComingSoon'
import { useAddToBasket } from '../components/AddToBasket'
import type { ProductAtBest } from '../api'
import type { Followed } from '../storage/profileStore'

/** What happened to a followed product's best nearby price since the person added it. */
export function change(f: Followed, p: ProductAtBest | undefined): number | null {
  if (f.price == null || p?.min_price == null) return null
  const d = Math.round((p.min_price - f.price) * 100) / 100
  return Math.abs(d) < 0.01 ? 0 : d
}

export default function FollowedPage() {
  const { api, data, toggleFollow, sawPrices } = useApp()
  const near = useNear()
  const followed = data?.settings.followed ?? []
  const keys = followed.map((f) => f.key).join(',')
  const state = useAsync(near && keys ? (s) => api.products(keys.split(','), near, s) : null, [keys, near?.id])
  const add = useAddToBasket()
  // From now on these are the prices the person knows.
  useEffect(() => {
    if (state.status === 'done' && near) sawPrices(state.value.products, near.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])
  const products = new Map(state.status === 'done' ? state.value.products.map((p) => [p.asked ?? p.key, p]) : [])
  const rows = followed.map((f) => {
    const p = products.get(f.key)
    return { f, p, d: change(f, p) }
  })
  /** How much the price moved, as a share of what it was: 1 € less means more on milk than on detergent. */
  const share = (r: (typeof rows)[number]) => Math.abs(r.d ?? 0) / (r.f.price || 1)
  const groups = [
    { title: 'Pojeftinilo otkad pratite', rows: rows.filter((r) => r.d != null && r.d < 0).sort((a, b) => share(b) - share(a)) },
    { title: 'Ista cijena', rows: rows.filter((r) => r.d === 0).sort((a, b) => Number(b.p?.on_special ?? false) - Number(a.p?.on_special ?? false)) },
    { title: 'Poskupjelo otkad pratite', rows: rows.filter((r) => r.d != null && r.d > 0).sort((a, b) => share(a) - share(b)) },
    { title: 'Bez usporedbe', rows: rows.filter((r) => r.d == null) },
  ].filter((g) => g.rows.length)

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Praćeni proizvodi</PageTitle>
      {followed.length === 0 ? (
        <div className="band">
          <p className="h-part">Još ništa ne pratite</p>
          <p className="mt-1 text-ink-soft">Na stranici proizvoda pritisnite „Prati cijenu”. Ovdje ćete vidjeti kad pojeftini ili dođe na akciju.</p>
          <Link to="/" className="mt-4 flex min-h-13 items-center justify-center rounded-lg bg-sea px-5 text-lg font-bold text-white hover:bg-sea-dark">
            Potraži proizvode
          </Link>
        </div>
      ) : (
        <>
          <p className="text-ink-soft">Najbolje cijene u blizini, uspoređene s danom kad ste počeli pratiti. Najveće pojeftinjenje je prvo.</p>
          {state.status === 'error' && <ErrorNote message={state.message} />}
          {state.status === 'loading' && <Spinner label="Provjeravam cijene…" />}
          {state.status === 'done' && (
            <>
              {groups[0]?.rows[0].d != null && groups[0].rows[0].d >= 0 && <p className="font-semibold">Još ništa nije pojeftinilo otkad pratite.</p>}
              {groups.map((g, n) => (
                <section key={g.title} aria-labelledby={`pr-${n}`}>
                  <h2 id={`pr-${n}`} className="h-part mb-2">
                    {g.title} <span className="num text-ink-soft">({g.rows.length})</span>
                  </h2>
                  <ul className="band-list">
                    {g.rows.map(({ f, p, d }) => (
                      <li key={f.key} className="contents">
                        {p ? (
                          <ul className="contents">
                            <ProductRow p={p} onAdd={add.request} note={<Since f={f} d={d} />} />
                          </ul>
                        ) : (
                          <div className="on-shelf flex flex-col pt-3">
                            <span className="px-4 font-semibold">{f.name}</span>
                            <span className="px-4 text-sm text-ink-soft">Više nije u cjenicima.</span>
                          </div>
                        )}
                        <div className="flex flex-wrap items-start border-b border-line">
                          <WishedPrice f={f} now={p?.min_price ?? null} />
                          <button type="button" onClick={() => toggleFollow(f)} className="min-h-11 px-4 text-left text-sm font-semibold text-sea underline underline-offset-4">
                            Prestani pratiti<span className="sr-only">: {f.name}</span>
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <ComingSoon keys={followed.map((f) => f.key)} />
            </>
          )}
          {add.dialog}
          <AlertSwitch />
        </>
      )}
    </div>
  )
}

/** A price of the person's own: only when the product comes down to it is it news. */
function WishedPrice({ f, now }: { f: Followed; now: number | null }) {
  const { setSettings } = useApp()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState(false)
  const id = useId()
  const set = (target: number | undefined) => {
    setSettings((s) => ({ followed: (s.followed ?? []).map((x) => (x.key === f.key ? { ...x, target } : x)) }))
    setOpen(false)
  }
  if (!open)
    return (
      <button
        type="button"
        onClick={() => {
          setText(f.target == null ? '' : f.target.toFixed(2).replace('.', ','))
          setError(false)
          setOpen(true)
        }}
        className="min-h-11 px-4 text-left text-sm font-semibold text-sea underline underline-offset-4"
      >
        {f.target == null ? 'Željena cijena' : <>Željena cijena: {formatEur(f.target)}{now != null && now <= f.target + 0.005 && ', dostignuta'}</>}
        <span className="sr-only">: {f.name}</span>
      </button>
    )
  return (
    <form
      noValidate
      className="w-full px-4 pb-3 pt-1"
      onSubmit={(e) => {
        e.preventDefault()
        const n = text.trim() ? parseAmount(text) : undefined
        if (n === null) setError(true)
        else set(n)
      }}
    >
      <label htmlFor={id} className="text-sm">
        Javi tek kad cijena bude ova ili manja
        <span className="sr-only">: {f.name}</span>
      </label>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <input
          id={id}
          autoFocus
          inputMode="decimal"
          autoComplete="off"
          placeholder="npr. 1,99"
          value={text}
          aria-invalid={error}
          aria-describedby={error ? `${id}-e` : undefined}
          onChange={(e) => setText(e.target.value)}
          className="min-h-12 w-28 rounded-lg border-2 border-ink bg-card px-3 text-lg"
        />
        <span aria-hidden="true">€</span>
        <button type="submit" className="min-h-12 rounded-lg bg-sea px-4 font-bold text-white hover:bg-sea-dark">
          Spremi
        </button>
        <button type="button" onClick={() => (f.target == null ? setOpen(false) : set(undefined))} className="min-h-12 px-2 font-semibold text-sea underline underline-offset-4">
          {f.target == null ? 'Odustani' : 'Ukloni'}
        </button>
      </div>
      {error && (
        <p id={`${id}-e`} role="alert" className="mt-1 text-sm font-semibold text-miss">
          Upišite cijenu, npr. 1,99.
        </p>
      )}
    </form>
  )
}

/** What the price did since the person began to follow it, and from which price and day. */
function Since({ f, d }: { f: Followed; d: number | null }) {
  const day = formatDateLong(f.addedAt.slice(0, 10))
  if (!d || f.price == null)
    return (
      <span className="mt-1 text-sm text-ink-soft">
        Pratite od {day}
        {f.price != null && d == null && <>, tada {formatEur(f.price)}</>}
      </span>
    )
  const percent = Math.round((Math.abs(d) / f.price) * 100)
  return (
    <span className="mt-1 text-sm leading-snug">
      <span className={`num font-bold ${d < 0 ? 'text-ok' : 'text-miss'}`}>
        {formatEur(Math.abs(d))} {d < 0 ? 'jeftinije' : 'skuplje'}
        {percent > 0 && <> ({percent} %)</>}
      </span>
      <span className="block text-ink-soft">
        Bilo <span className="num">{formatEur(f.price)}</span> kad ste počeli pratiti, {day}
      </span>
    </span>
  )
}
