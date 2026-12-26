import { useEffect, useRef, useState } from 'react'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { directionsUrl } from '../lib/directions'
import { askPosition, type Position } from '../lib/gps'
import { formatDistance, formatEur } from '../lib/format'
import { HoursCredit, OpenHours } from './OpenHours'
import { ApproxBadge, ErrorNote, PinIcon, PriceFigure, PublishedOn, Spinner } from './bits'
import type { ProductKey } from '../api'

export interface ChainChoice {
  code: string
  name: string
}

/** The button under a chain's price. */
export function ClosestButton({ chain, onOpen, className = '', quiet = false }: { chain: ChainChoice; onOpen: (c: ChainChoice) => void; className?: string; /** Without a frame, for long lists. */ quiet?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(chain)}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg text-left font-semibold text-sea ${
        quiet ? '-ml-0.5 pr-2 text-sm underline underline-offset-4' : 'border-2 border-sea px-3 hover:bg-sea-wash'
      } ${className}`}
    >
      <PinIcon className="shrink-0" />
      Najbliži {chain.name}
    </button>
  )
}

/** The chain's closest shops that have this product, with the price there and the way to them. */
export function ClosestShopDialog({ productKey, productName, chain, onClose }: { productKey: ProductKey; productName: string; chain: ChainChoice | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { api } = useApp()
  const near = useNear()
  const [me, setMe] = useState<Position | null>(null)
  const [gps, setGps] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const from = me ?? near
  const [tries, setTries] = useState(0)
  const state = useAsync(chain && from ? (s) => api.nearest(productKey, chain.code, { lat: from.lat, lon: from.lon }, s) : null, [
    productKey,
    chain?.code,
    from?.lat,
    from?.lon,
    tries,
  ])

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (chain && !d.open) d.showModal()
    if (!chain && d.open) d.close()
  }, [chain])

  async function locate() {
    setGps({ busy: true, error: null })
    try {
      setMe(await askPosition())
      setGps({ busy: false, error: null })
    } catch (e) {
      setGps({ busy: false, error: (e as Error).message })
    }
  }

  const ownPlace = me != null || near?.source === 'gps'
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="closest-h"
      className="m-0 mt-auto max-h-[88dvh] w-full max-w-none overflow-y-auto rounded-t-2xl bg-card p-0 text-ink shadow-2xl sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      {chain && (
        <div className="flex flex-col gap-3 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div className="flex items-start justify-between gap-4">
            <h2 id="closest-h" className="h-part !text-[2.1rem]">
              Najbliži {chain.name}
            </h2>
            <button type="button" onClick={onClose} className="-mr-2 -mt-1 min-h-11 min-w-11 rounded-full font-semibold text-sea">
              Zatvori
            </button>
          </div>
          <p className="-mt-1 text-ink-soft">
            Trgovine koje imaju {productName}, {ownPlace ? 'od vaše lokacije' : `od mjesta „${near?.label}”`}.
          </p>
          {!ownPlace && (
            <button
              type="button"
              onClick={locate}
              disabled={gps.busy}
              className="flex min-h-12 items-center justify-center gap-2 rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash disabled:opacity-60"
            >
              <PinIcon />
              {gps.busy ? 'Tražim vašu lokaciju…' : 'Traži od moje lokacije'}
            </button>
          )}
          {gps.error && (
            <p role="alert" className="text-miss">
              {gps.error}
            </p>
          )}
          <div aria-live="polite">
            {state.status === 'loading' && <Spinner label="Tražim najbližu trgovinu…" />}
            {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
            {state.status === 'done' && state.value.stores.length === 0 && (
              <p>Nijedna trgovina lanca {chain.name} kojoj znamo mjesto na karti trenutno nema ovaj proizvod.</p>
            )}
            {state.status === 'done' && state.value.stores.length > 0 && (
              <ol className="-mx-5 divide-y divide-line border-y border-line">
                {state.value.stores.map(({ store, effective_price, special_price, price }, i) => (
                  <li key={store.id} className="px-5 py-3">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className={i === 0 ? 'text-lg font-bold leading-snug' : 'font-semibold leading-snug'}>
                          {store.address}
                          {store.city && `, ${store.city}`}
                        </p>
                        <p className="text-sm text-ink-soft">
                          {formatDistance(store.distance_km, store.location_precision)}
                          {store.location_precision === 'town' && <ApproxBadge />}
                          {', '}
                          <PublishedOn date={store.price_date} />
                        </p>
                        <OpenHours hours={store.hours} week={i === 0} />
                      </div>
                      <div className="flex flex-col items-end text-right">
                        <PriceFigure amount={effective_price} className="text-[1.9rem]" />
                        {special_price != null && special_price < price && (
                          <p className="text-sm text-ink-soft">
                            akcija, prije <span className="num">{formatEur(price)}</span>
                          </p>
                        )}
                      </div>
                    </div>
                    <a
                      href={directionsUrl(store)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`mt-2 flex min-h-12 items-center justify-center rounded-lg px-4 font-semibold ${
                        i === 0 ? 'bg-sea text-white hover:bg-sea-dark' : 'border-2 border-sea text-sea hover:bg-sea-wash'
                      }`}
                    >
                      Upute do trgovine
                      <span className="sr-only">, {store.address} (otvara Google karte)</span>
                    </a>
                  </li>
                ))}
              </ol>
            )}
            {state.status === 'done' && state.value.stores.some((x) => x.store.hours) && <HoursCredit />}
          </div>
        </div>
      )}
    </dialog>
  )
}
