import { useState } from 'react'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatDistance, plural } from '../lib/format'
import { ChainName, ErrorNote, PageTitle, Spinner } from '../components/bits'
import { fold } from '../lib/text'
import type { ProfileSettings } from '../storage/profileStore'

const CHOICES: { value: NonNullable<ProfileSettings['compare']>; label: string; about: string }[] = [
  { value: 'all', label: 'Sve trgovine u blizini', about: 'Svi lanci u odabranoj udaljenosti.' },
  { value: 'chains', label: 'Samo moji lanci', about: 'Na primjer samo Konzum, Spar i Lidl.' },
  { value: 'stores', label: 'Samo moje trgovine', about: 'Točno one u koje idete, bez obzira na udaljenost.' },
]

/** What every price in the app is compared across. */
export default function MyShopsPage() {
  const { data, meta, setSettings } = useApp()
  const s = data?.settings
  if (!s) return null
  const compare = s.compare ?? 'all'
  const chains = s.myChains ?? []
  return (
    <div className="flex flex-col gap-5">
      <div>
        <PageTitle>Moje trgovine</PageTitle>
        <p className="mt-2 text-ink-soft">Odaberite što uspoređujemo u pretrazi, akcijama i košarici.</p>
      </div>
      <fieldset className="band-list divide-y divide-line">
        <legend className="sr-only">Što uspoređujemo</legend>
        {CHOICES.map((c) => (
          <label key={c.value} className="flex min-h-14 cursor-pointer items-start gap-3 px-4 py-3 hover:bg-sea-wash">
            <input type="radio" name="compare" checked={compare === c.value} onChange={() => setSettings({ compare: c.value })} className="mt-1 size-5 accent-sea" />
            <span>
              <span className="block text-lg font-semibold leading-tight">{c.label}</span>
              <span className="block text-sm text-ink-soft">{c.about}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {compare === 'chains' && (
        <section aria-labelledby="ch-h">
          <h2 id="ch-h" className="h-part mb-2">
            Moji lanci
          </h2>
          {!meta && <p className="text-ink-soft">Popis lanaca se još učitava. Ako se ne pojavi, provjerite internet.</p>}
          {meta && chains.length === 0 && <p className="mb-2 text-ink-soft">Dok ne odaberete nijedan, uspoređujemo sve.</p>}
          <ul className={meta ? 'band-list divide-y divide-line' : 'hidden'}>
            {[...(meta?.chains ?? [])]
              .sort((a, b) => b.stores - a.stores)
              .map((c) => (
                <li key={c.code}>
                  <label className="flex min-h-13 cursor-pointer items-center gap-3 px-4 hover:bg-sea-wash">
                    <input
                      type="checkbox"
                      checked={chains.includes(c.code)}
                      onChange={(e) =>
                        setSettings((x) => ({ myChains: e.target.checked ? [...(x.myChains ?? []), c.code] : (x.myChains ?? []).filter((y) => y !== c.code) }))
                      }
                      className="size-5 accent-sea"
                    />
                    <ChainName code={c.code} name={c.name} className="text-lg" />
                    <span className="ml-auto text-sm text-ink-soft">{c.stores} {plural(c.stores, 'trgovina', 'trgovine', 'trgovina')}</span>
                  </label>
                </li>
              ))}
          </ul>
        </section>
      )}
      {compare === 'stores' && <Stores />}
    </div>
  )
}

const MAX_STORES = 50
/** Shops listed before the person has to narrow the search. */
const SHOWN = 40

function Stores() {
  const { api, data, setSettings } = useApp()
  const s = data!.settings
  const mine = s.myStores ?? []
  const [filter, setFilter] = useState('')
  const [tries, setTries] = useState(0)
  const [said, setSaid] = useState('')
  const state = useAsync((sig) => api.storesNear({ lat: s.place.lat, lon: s.place.lon, radius_km: s.radiusKm }, sig), [s.place.lat, s.place.lon, s.radiusKm, tries])
  const words = fold(filter).split(/\s+/).filter(Boolean)
  const near = state.status === 'done' ? state.value.stores.filter((x) => !mine.some((m) => m.id === x.id)) : []
  // Every word, in any order and without accents: "spar ilica", "subiceva".
  const match = near.filter((x) => {
    const t = fold(`${x.chain_name} ${x.address} ${x.city}`)
    return words.every((w) => t.includes(w))
  })
  const shown = match.slice(0, SHOWN)
  return (
    <>
      <section aria-labelledby="ms-h">
        <h2 id="ms-h" className="h-part mb-2">
          Odabrane trgovine
        </h2>
        {mine.length === 0 ? (
          <p className="text-ink-soft">Dok ne odaberete nijednu, uspoređujemo sve u blizini.</p>
        ) : (
          <ul className="band-list divide-y divide-line">
            {mine.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <ChainName code={m.chain} name={m.chain_name} />
                  <span className="block text-sm text-ink-soft">
                    {m.address}, {m.city}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSettings((x) => ({ myStores: (x.myStores ?? []).filter((y) => y.id !== m.id) }))
                    setSaid(`Uklonjeno: ${m.chain_name}, ${m.address}.`)
                  }}
                  className="min-h-11 px-2 font-semibold text-sea underline underline-offset-4"
                >
                  Ukloni<span className="sr-only"> {m.chain_name}, {m.address}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="add-h">
        <h2 id="add-h" className="h-part">
          Dodaj trgovinu
        </h2>
        <p className="mb-2 mt-1 text-ink-soft">Trgovine oko mjesta „{s.place.label}”, do {s.radiusKm} km. Mjesto mijenjate na vrhu ekrana.</p>
        <label className="block font-semibold">
          Traži po lancu ili ulici
          <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal" />
        </label>
        {state.status === 'loading' && <Spinner label="Tražim trgovine…" />}
        {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
        <p role="status" className="sr-only">
          {said}
        </p>
        {mine.length >= MAX_STORES && <p className="mt-2">Odabrali ste najviše što može, {MAX_STORES} trgovina. Uklonite neku da dodate drugu.</p>}
        {state.status === 'done' && (
          <ul className="band-list mt-3 divide-y divide-line">
            {shown.map((x) => (
              <li key={x.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <ChainName code={x.chain} name={x.chain_name} />
                  <span className="block text-sm text-ink-soft">
                    {x.address}, {x.city}, {formatDistance(x.distance_km, x.location_precision, false)}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={mine.length >= MAX_STORES}
                  onClick={() => {
                    setSettings((y) => ({ myStores: [...(y.myStores ?? []), { id: x.id, chain: x.chain, chain_name: x.chain_name, address: x.address, city: x.city }] }))
                    setSaid(`Dodano: ${x.chain_name}, ${x.address}.`)
                  }}
                  className="min-h-11 rounded-lg border-2 border-sea px-3 font-semibold text-sea hover:bg-sea-wash disabled:opacity-60"
                >
                  Dodaj<span className="sr-only"> {x.chain_name}, {x.address}</span>
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-4 py-3 text-ink-soft">Nema takve trgovine u ovom krugu.</li>}
          </ul>
        )}
        {match.length > shown.length && (
          <p className="mt-2 text-ink-soft">
            Prikazano je {shown.length} najbližih od {match.length}. Za ostale upišite lanac ili ulicu.
          </p>
        )}
      </section>
    </>
  )
}
