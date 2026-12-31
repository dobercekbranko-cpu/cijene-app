import { useState } from 'react'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { distanceFromYou, formatEur, plural } from '../lib/format'
import type { BasketRequest } from '../api'
import { ChainName, ErrorNote, PriceFigure, PublishedOn, ShelfTag, Spinner } from './bits'

/** The same basket in all shops of the country, on request: the best shop of every chain. */
export function CountryBasket({ request, here }: { request: BasketRequest; here: number | null }) {
  const { api } = useApp()
  const [open, setOpen] = useState(false)
  const [tries, setTries] = useState(0)
  const asked = JSON.stringify(request)
  const state = useAsync(open ? (s) => api.basketCountry(JSON.parse(asked), s) : null, [open, asked, tries])
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-13 w-full rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
        Usporedi u cijeloj Hrvatskoj
      </button>
    )
  const v = state.status === 'done' ? state.value : null
  const full = v?.chains.filter((c) => c.found === v.items) ?? []
  const part = v?.chains.filter((c) => c.found < v.items) ?? []
  const best = full[0]
  return (
    <section aria-labelledby="hr-h">
      <h2 id="hr-h" className="h-part">
        U cijeloj Hrvatskoj
      </h2>
      {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Uspoređujem sve trgovine u Hrvatskoj…" />}
      {v && (
        <>
          <p className="mb-2 mt-1">
            {best ? (
              <>
                Najmanje <strong className="num">{formatEur(best.total)}</strong>
                {here !== null && here - best.total > 0.004 && <>, {formatEur(here - best.total)} manje nego u blizini</>}
                {here !== null && here - best.total <= 0.004 && <>, isto kao u blizini</>}. Sve ima {v.stores_complete.toLocaleString('hr')} od {v.stores_compared.toLocaleString('hr')} {plural(v.stores_compared, 'trgovine', 'trgovine', 'trgovina')}.
              </>
            ) : (
              'Nijedna trgovina u Hrvatskoj nema sve s popisa.'
            )}{' '}
            Za svaki lanac prikazana je najpovoljnija trgovina.
          </p>
          <ol className="band-list divide-y divide-line">
            {[...full, ...part].map((c) => (
              <li key={c.store.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <ChainName code={c.store.chain} name={c.store.chain_name} className="font-semibold" />
                  <span className="block leading-snug">{[c.store.address, c.store.city].filter(Boolean).join(', ')}</span>
                  <span className="block text-sm text-ink-soft">
                    {distanceFromYou(c.store.distance_km, c.store.location_precision)}. <PublishedOn start date={c.store.price_date} />
                    {c.same_total > 1 && <span className="block">Isti zbroj u {c.same_total} {plural(c.same_total, 'trgovini', 'trgovine', 'trgovina')} ovog lanca</span>}
                    {c.found < v.items && (
                      <span className="block text-miss">
                        Nedostaje {v.items - c.found} od {v.items}
                      </span>
                    )}
                  </span>
                </div>
                {c === best ? <ShelfTag amount={c.total} size="sm" /> : <PriceFigure amount={c.total} className={c.found < v.items ? 'text-[1.6rem] text-ink-soft' : undefined} />}
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}
