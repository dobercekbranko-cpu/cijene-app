import { HoursCredit, OpenHours } from '../components/OpenHours'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatDistance, plural } from '../lib/format'
import { ApproxBadge, ChainName, ErrorNote, PageTitle, PublishedOn, Spinner, chainColor } from '../components/bits'
import { directionsUrl } from '../lib/directions'
import type { Store } from '../api'

// Free OpenStreetMap-based vector tiles, no key needed. Attribution comes with the style.
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'

/** Shops listed under the map before "Prikaži još". */
const SHOWN = 20

/** A rough circle polygon for the search radius. */
type CircleFeature = { type: 'Feature'; properties: Record<string, never>; geometry: { type: 'Polygon'; coordinates: [number, number][][] } }
function circle(lat: number, lon: number, km: number, steps = 64): CircleFeature {
  const coords: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI
    const dLat = (km / 111.32) * Math.sin(a)
    const dLon = (km / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(a)
    coords.push([lon + dLon, lat + dLat])
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [coords] } }
}

export default function MapPage() {
  const { api, setPlace } = useApp()
  const near = useNear()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const picking = params.get('odabir') === '1'
  const [tries, setTries] = useState(0)
  const state = useAsync(near ? (s) => api.storesNear(near, s) : null, [near?.id, tries])
  const stores = state.status === 'done' ? state.value.stores : []
  const [active, setActive] = useState<number | null>(null)
  const chosen = stores.find((s) => s.id === active)

  const box = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const markers = useRef<maplibregl.Marker[]>([])
  const pins = useRef(new Map<number, HTMLElement>())
  const [mapError, setMapError] = useState<'offline' | 'device' | null>(null)
  const [showAll, setShowAll] = useState(false)
  const pickingRef = useRef(picking)
  pickingRef.current = picking

  // Create the map once.
  useEffect(() => {
    if (!box.current || !near) return
    let m: maplibregl.Map
    try {
      m = new maplibregl.Map({
        container: box.current,
        style: STYLE_URL,
        center: [near.lon, near.lat],
        zoom: 13,
        attributionControl: { compact: false },
        cooperativeGestures: false,
        // The map's own words, which only a screen reader or a pointer over the button brings up.
        locale: { 'Map.Title': 'Karta', 'NavigationControl.ZoomIn': 'Približi', 'NavigationControl.ZoomOut': 'Udalji' },
      })
    } catch {
      setMapError('device') // no WebGL: old phone, or graphics switched off in the browser
      return
    }
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.on('error', (e) => {
      if (String((e as { error?: Error }).error?.message ?? '').match(/style|Failed to fetch/i)) setMapError('offline')
    })
    m.on('click', (e) => {
      if (!pickingRef.current) return
      setPlace({ lat: e.lngLat.lat, lon: e.lngLat.lng, label: 'Točka na karti', source: 'map' })
      setParams({}, { replace: true })
    })
    map.current = m
    return () => {
      m.remove()
      map.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near != null]) // the place comes from the device a moment after the page opens

  // Draw the radius and the person's point whenever they change.
  useEffect(() => {
    const m = map.current
    if (!m || !near) return
    const draw = () => {
      const data = circle(near.lat, near.lon, near.radius_km)
      const src = m.getSource('radius') as maplibregl.GeoJSONSource | undefined
      if (src) src.setData(data)
      else {
        m.addSource('radius', { type: 'geojson', data })
        m.addLayer({ id: 'radius-fill', type: 'fill', source: 'radius', paint: { 'fill-color': '#0a6c80', 'fill-opacity': 0.07 } })
        m.addLayer({ id: 'radius-line', type: 'line', source: 'radius', paint: { 'line-color': '#0a6c80', 'line-width': 2, 'line-dasharray': [2, 1.5] } })
      }
      const b = data.geometry.coordinates[0].reduce(
        (acc: maplibregl.LngLatBounds, [x, y]: [number, number]) => acc.extend([x, y]),
        new maplibregl.LngLatBounds([near.lon, near.lat], [near.lon, near.lat]),
      )
      m.fitBounds(b, { padding: 24, duration: 0 })
    }
    if (m.isStyleLoaded()) draw()
    else m.once('load', draw)
  }, [near?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Markers: the person and every store. Approximate (town-level) stores get a dashed pin.
  useEffect(() => {
    const m = map.current
    if (!m || !near) return
    markers.current.forEach((mk) => mk.remove())
    markers.current = []
    pins.current.clear()
    const me = document.createElement('div')
    me.className = 'me-pin'
    me.setAttribute('aria-hidden', 'true')
    markers.current.push(new maplibregl.Marker({ element: me }).setLngLat([near.lon, near.lat]).addTo(m))
    for (const s of stores) {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = `store-pin${s.location_precision === 'town' ? ' approx' : ''}`
      // The same shops are in the list below: the keyboard does not have to walk through hundreds of pins.
      el.tabIndex = -1
      pins.current.set(s.id, el)
      el.style.background = chainColor(s.chain)
      el.setAttribute('aria-label', `${s.chain_name}, ${s.address}${s.location_precision === 'town' ? ', približna lokacija' : ''}`)
      el.addEventListener('click', (ev) => {
        ev.stopPropagation()
        setActive(s.id)
      })
      markers.current.push(new maplibregl.Marker({ element: el, anchor: 'bottom-left' }).setLngLat([s.lon, s.lat]).addTo(m))
    }
  }, [state, near?.lat, near?.lon]) // eslint-disable-line react-hooks/exhaustive-deps

  // Only the pressed pin changes, not all of them.
  useEffect(() => {
    pins.current.forEach((el, id) => el.classList.toggle('active', id === active))
  }, [active, state])

  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageTitle>Trgovine u blizini</PageTitle>
        <p className="mt-1 text-ink-soft">
          {near?.stores ? 'Trgovine koje ste odabrali.' : `U krugu od ${near?.radius_km} km oko mjesta „${near?.label}”.`}
        </p>
      </div>

      {picking && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-lg bg-sea px-4 py-2 font-semibold text-white">
          Dodirnite kartu na mjestu gdje kupujete.
          <button type="button" className="min-h-11 underline underline-offset-4" onClick={() => setParams({}, { replace: true })}>
            Odustani
          </button>
        </div>
      )}

      <div className="relative -mx-4 overflow-hidden border-y border-line bg-sea-wash">
        <div
          ref={box}
          className={mapError === 'device' ? 'hidden' : `h-[46vh] min-h-72 w-full ${picking ? 'cursor-crosshair' : ''}`}
          role="region"
          aria-label="Karta trgovina. Isti popis trgovina nalazi se ispod karte."
        />
        {mapError && (
          <p className={mapError === 'device' ? 'px-4 py-3' : 'absolute inset-x-3 bottom-10 rounded-lg bg-card p-3 text-sm shadow'}>
            {mapError === 'offline'
              ? 'Karta se trenutno ne može učitati. Provjerite internet; popis trgovina ispod radi i bez nje.'
              : 'Ovaj preglednik ne može nacrtati kartu. Sve trgovine su na popisu ispod.'}
          </p>
        )}
      </div>
      {/* The pressed shop stands right under the map, so the map stays in view. */}
      <div aria-live="polite" className="-mt-4">
        {chosen ? (
          <ul aria-label="Odabrana trgovina" className="-mx-4 border-b border-line bg-card">
            <StoreItem s={chosen} week />
          </ul>
        ) : mapError === 'device' ? null : (
          <p className="pt-2 text-sm text-ink-soft">Pritisnite oznaku na karti za adresu i upute.</p>
        )}
      </div>
      {mapError !== 'device' && stores.some((s) => s.location_precision === 'town') && (
        <p className="-mt-2 flex items-center gap-1.5 text-sm text-ink-soft">
          <span aria-hidden="true" className="inline-block size-3 shrink-0 rounded-full border-2 border-dashed border-ink-soft" />
          Isprekidani rub: znamo samo grad, ne i točno mjesto.
        </p>
      )}

      {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Tražim trgovine…" />}
      {state.status === 'done' && (
        <section aria-labelledby="list-h">
          <h2 id="list-h" className="mb-2 h-part">
            {stores.length} {plural(stores.length, 'trgovina', 'trgovine', 'trgovina')}, najbliže prve
          </h2>
          {stores.length === 0 && <p className="text-ink-soft">Nema trgovina u ovom krugu. Povećajte udaljenost pritiskom na lokaciju na vrhu ekrana.</p>}
          <ul className="band-list divide-y divide-line">
            {(showAll ? stores : stores.slice(0, SHOWN)).map((s) => (
              <StoreItem key={s.id} s={s} onShow={mapError === 'device' ? undefined : () => {
                setActive(s.id)
                map.current?.flyTo({ center: [s.lon, s.lat], zoom: 15 })
                box.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }} />
            ))}
          </ul>
          {stores.some((s) => s.hours) && <HoursCredit className="mt-2" />}
          {!showAll && stores.length > SHOWN && (
            <button type="button" onClick={() => setShowAll(true)} className="mt-3 min-h-12 w-full rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
              Prikaži još {stores.length - SHOWN}
            </button>
          )}
          <button type="button" onClick={() => navigate('/kosarica')} className="mt-4 min-h-12 w-full rounded-lg bg-sea font-semibold text-white hover:bg-sea-dark">
            Usporedi košaricu u ovim trgovinama
          </button>
        </section>
      )}
    </div>
  )
}

function StoreItem({ s, onShow, week = false }: { s: Store; onShow?: () => void; week?: boolean }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <ChainName code={s.chain} name={s.chain_name} />
        {s.type && <span className="text-sm text-ink-soft"> ({s.type})</span>}
        <p className="text-ink-soft">
          {s.address}, {s.city}
        </p>
        <p className="text-sm text-ink-soft">
          {formatDistance(s.distance_km, s.location_precision)}
          {s.location_precision === 'town' && <ApproxBadge />}
          {', cjenik: '}
          <PublishedOn date={s.price_date} />
        </p>
        <OpenHours hours={s.hours} week={week} />
      </div>
      <div className="flex shrink-0 flex-col items-stretch gap-1.5">
      <a
        href={directionsUrl(s)}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-11 items-center justify-center rounded-lg bg-sea px-3 text-sm font-semibold text-white hover:bg-sea-dark"
        aria-label={`Upute do trgovine ${s.chain_name}, ${s.address} (otvara Google karte)`}
      >
        Upute
      </a>
      {onShow && (
        <button
          type="button"
          onClick={onShow}
          className="min-h-11 rounded-lg border-2 border-sea px-3 text-sm font-semibold text-sea hover:bg-sea-wash"
          aria-label={`Na karti: ${s.chain_name}, ${s.address}`}
        >
          Na karti
        </button>
      )}
      </div>
    </li>
  )
}
