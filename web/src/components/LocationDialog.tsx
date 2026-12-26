import { useEffect, useId, useRef, useState } from 'react'
import { plural } from '../lib/format'
import { Link, useNavigate } from 'react-router'
import { useApp } from '../state/AppState'
import { findTowns } from '../lib/towns'
import type { Place } from '../api'
import { askPosition } from '../lib/gps'
import { RADIUS_MAX_KM, RADIUS_MIN_KM } from '../lib/geo'
import { PinIcon } from './bits'

/** Choose where to compare: GPS, a typed town, or a pin on the map; plus the radius. */
export function LocationDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { data, setPlace, setRadius, api } = useApp()
  const navigate = useNavigate()
  const [town, setTown] = useState('')
  const [gps, setGps] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const radiusId = useId()
  const townId = useId()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open, data != null]) // pressed before the saved place was read: it opens as soon as it is

  // Any town with a store, from the API (/places). Without internet: the built-in list of larger towns.
  const [found, setFound] = useState<{ q: string; places: Place[]; offline: boolean }>({ q: '', places: [], offline: false })
  useEffect(() => {
    const q = town.trim()
    if (q.length < 2) return
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      api.places(q, ctrl.signal).then(
        (r) => setFound({ q, places: r.places.slice(0, 8), offline: false }),
        (e: Error) => {
          if (e?.name !== 'AbortError') setFound({ q, places: findTowns(q, 8), offline: true })
        },
      )
    }, 250)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [town, api])

  // The slider moves at once; the prices are asked for only when it rests, not at every kilometre.
  const [km, setKm] = useState<number | null>(null)
  const save = useRef(setRadius)
  save.current = setRadius
  useEffect(() => {
    if (km == null) return
    const done = () => {
      save.current(km)
      setKm(null)
    }
    if (!open) return done()
    const t = setTimeout(done, 350)
    return () => clearTimeout(t)
  }, [km, open])

  if (!data) return null
  const radius = km ?? data.settings.radiusKm
  const q = town.trim()
  const matches = found.q === q ? found.places : []
  const searching = q.length >= 2 && found.q !== q

  async function useGps() {
    setGps({ busy: true, error: null })
    try {
      setPlace({ ...(await askPosition()), label: 'Moja lokacija', source: 'gps' })
      setGps({ busy: false, error: null })
      onClose()
    } catch (e) {
      setGps({ busy: false, error: (e as Error).message })
    }
  }

  function choose(t: Place) {
    setPlace({ lat: t.lat, lon: t.lon, label: t.name, source: 'town' })
    setTown('')
    onClose()
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="loc-title"
      className="m-0 mt-auto w-full max-w-none rounded-t-2xl bg-card p-0 text-ink shadow-2xl sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      <div className="flex flex-col gap-5 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-4">
          <h2 id="loc-title" className="h-part !text-[2.1rem]">
            Gdje kupujete?
          </h2>
          <button type="button" onClick={onClose} className="-mr-2 -mt-1 min-h-11 min-w-11 rounded-full font-semibold text-sea">
            Gotovo
          </button>
        </div>

        <p className="-mt-3 text-ink-soft">
          Sada: <strong className="text-ink">{data.settings.place.label}</strong>
        </p>

        <button
          type="button"
          onClick={useGps}
          disabled={gps.busy}
          className="flex min-h-12 items-center justify-center gap-2 rounded-lg bg-sea px-4 font-semibold text-white hover:bg-sea-dark disabled:opacity-60"
        >
          <PinIcon />
          {gps.busy ? 'Tražim vašu lokaciju…' : 'Koristi moju lokaciju'}
        </button>
        {gps.error && (
          <p role="alert" className="-mt-2 text-miss">
            {gps.error}
          </p>
        )}

        <div>
          <label htmlFor={townId} className="mb-1 block font-semibold">
            Ili upišite mjesto
          </label>
          <input
            id={townId}
            type="search"
            value={town}
            onChange={(e) => setTown(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches[0]) choose(matches[0])
            }}
            enterKeyHint="done"
            placeholder="npr. Osijek"
            autoComplete="off"
            className="min-h-12 w-full rounded-lg border-2 border-ink bg-card px-4 text-lg"
          />
          {q.length === 1 && <p className="mt-2 text-sm text-ink-soft">Upišite barem dva slova.</p>}
          {q.length >= 2 && (
            <ul className="mt-2 divide-y divide-line rounded-lg border border-line" aria-label="Pronađena mjesta" aria-busy={searching}>
              {searching && <li className="p-3 text-ink-soft">Tražim…</li>}
              {!searching && found.offline && matches.length > 0 && (
                <li className="p-3 text-sm text-ink-soft">Bez veze s poslužiteljem: prikazujem samo veće gradove.</li>
              )}
              {!searching && matches.length === 0 && (
                <li className="p-3 text-ink-soft">Nema trgovina u mjestu tog imena. Provjerite naziv ili odaberite točku na karti.</li>
              )}
              {!searching && matches.map((t) => (
                <li key={`${t.name} ${t.zipcode ?? ''}`}>
                  <button
                    type="button"
                    className="min-h-12 w-full px-4 text-left hover:bg-sea-wash"
                    onClick={() => choose(t)}
                  >
                    {t.name}
                    {t.zipcode && <span className="text-ink-soft"> ({t.zipcode})</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            onClose()
            navigate('/karta?odabir=1')
          }}
          className="min-h-12 rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash"
        >
          Odaberi točku na karti
        </button>

        <Link to="/moje-trgovine" onClick={onClose} className="flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
          Uspoređuj samo lance ili trgovine koje odaberem
        </Link>

        <div>
          <label htmlFor={radiusId} className="flex items-baseline justify-between font-semibold">
            Udaljenost do trgovine
            <output htmlFor={radiusId} className="num text-lg font-bold">
              {radius} km
            </output>
          </label>
          <input
            id={radiusId}
            type="range"
            min={RADIUS_MIN_KM}
            max={RADIUS_MAX_KM}
            step={1}
            value={radius}
            aria-valuetext={`${radius} ${plural(radius, 'kilometar', 'kilometra', 'kilometara')}`}
            onChange={(e) => setKm(Number(e.target.value))}
            className="mt-2 h-11 w-full"
          />
          <div className="flex justify-between text-sm text-ink-soft" aria-hidden="true">
            <span>{RADIUS_MIN_KM} km</span>
            <span>{RADIUS_MAX_KM} km</span>
          </div>
        </div>
      </div>
    </dialog>
  )
}
