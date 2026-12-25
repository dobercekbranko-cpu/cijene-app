import { Link } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatDateLong, formatEur } from '../lib/format'
import { ErrorNote, PageTitle, Spinner } from '../components/bits'
import { ProductRow } from '../components/ProductRow'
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
  const { api, data, toggleFollow } = useApp()
  const near = useNear()
  const followed = data?.settings.followed ?? []
  const keys = followed.map((f) => f.key).join(',')
  const state = useAsync(near && keys ? (s) => api.products(keys.split(','), near, s) : null, [keys, near?.id])
  const add = useAddToBasket()
  const byKey = new Map(state.status === 'done' ? state.value.products.map((p) => [p.asked ?? p.key, p]) : [])
  // Cheaper than when it was added comes first, then what is on offer.
  const rank = (f: Followed) => ((change(f, byKey.get(f.key)) ?? 0) < 0 ? 0 : byKey.get(f.key)?.on_special ? 1 : 2)
  const rows = [...followed].sort((a, b) => rank(a) - rank(b))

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
          <p className="text-ink-soft">Najbolje cijene u blizini danas. Pojeftinjeli proizvodi su prvi.</p>
          {state.status === 'error' && <ErrorNote message={state.message} />}
          {state.status === 'loading' && <Spinner label="Provjeravam cijene…" />}
          {state.status === 'done' && (
            <ul className="band-list">
              {rows.map((f) => {
                const p = byKey.get(f.key)
                const d = change(f, p)
                const stop = (
                  <button type="button" onClick={() => toggleFollow(f)} className="min-h-11 px-4 text-left text-sm font-semibold text-sea underline underline-offset-4">
                    Prestani pratiti<span className="sr-only">: {f.name}</span>
                  </button>
                )
                if (!p)
                  return (
                    <li key={f.key} className="on-shelf flex flex-col pt-3">
                      <span className="px-4 font-semibold">{f.name}</span>
                      <span className="px-4 text-sm text-ink-soft">Više nije u cjenicima.</span>
                      {stop}
                    </li>
                  )
                return (
                  <li key={f.key} className="contents">
                    <ul className="contents">
                      <ProductRow
                        p={p}
                        onAdd={add.request}
                        note={
                          d != null && d !== 0 ? (
                            <span className={`mt-1 text-sm font-semibold ${d < 0 ? 'text-ok' : 'text-miss'}`}>
                              {formatEur(Math.abs(d))} {d < 0 ? 'jeftinije' : 'skuplje'} nego {formatDateLong(f.addedAt.slice(0, 10))}
                            </span>
                          ) : undefined
                        }
                      />
                    </ul>
                    <div className="border-b border-line">{stop}</div>
                  </li>
                )
              })}
            </ul>
          )}
          {add.dialog}
        </>
      )}
    </div>
  )
}
