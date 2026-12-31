import { useState } from 'react'
import { Link } from 'react-router'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { leafletDates, today } from '../lib/leaflets'
import type { Leaflet } from '../api'
import { ChainName, ErrorNote, PageTitle, Spinner } from '../components/bits'

const FUEL = 'https://mzoe-gor.hr/'

/** The chains' current leaflets, shown from the chains' own sites, and where to find fuel prices. */
export default function LeafletsPage() {
  const { api, data } = useApp()
  const [tries, setTries] = useState(0)
  const state = useAsync((s) => api.leaflets(s), [tries])
  const mine = data?.settings.myChains ?? []
  const chains = state.status === 'done' ? [...state.value.chains].sort((a, b) => Number(mine.includes(b.chain)) - Number(mine.includes(a.chain))) : []
  const some = chains.filter((c) => c.leaflets.length)
  const none = chains.filter((c) => !c.leaflets.length)
  return (
    <div className="flex flex-col gap-6">
      <div>
        <PageTitle>Letci i gorivo</PageTitle>
        <p className="mt-2 text-ink-soft">Cijeli letci, onako kako ih je lanac objavio na svojoj stranici.</p>
        <Link to="/uskoro" className="mt-1 inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
          Akcije koje dolaze, kao popis
        </Link>
      </div>
      {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Učitavam letke…" />}
      {state.status === 'done' && !some.length && <p>Trenutačno nemamo nijedan letak. Pokušajte sutra ili otvorite stranicu lanca.</p>}
      {some.map((c) => (
        <section key={c.chain} aria-labelledby={`let-${c.chain}`}>
          <h2 id={`let-${c.chain}`} className="mb-2 text-xl font-bold">
            <ChainName code={c.chain} name={c.chain_name} />
          </h2>
          <ul className="shelf">
            {c.leaflets.map((l, nr) => (
              <li key={l.url}>
                <Card chain={c.chain} name={c.chain_name} nr={nr} leaflet={l} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {none.length > 0 && (
        <section aria-labelledby="let-h">
          <h2 id="let-h" className="h-part mb-2">
            Ostali lanci
          </h2>
          <ul className="band-list divide-y divide-line">
            {none.map((c) => (
              <Out key={c.chain} url={c.page} title={c.chain_name} about={c.readable ? 'Na stranici lanca nema aktualnog letka' : 'Letak je samo na stranici lanca'} />
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="gas-h">
        <h2 id="gas-h" className="h-part mb-2">
          Cijene goriva
        </h2>
        <ul className="band-list">
          <Out url={FUEL} title="Službena tražilica cijena goriva" about="Ministarstvo gospodarstva, sve postaje u Hrvatskoj" />
        </ul>
      </section>
    </div>
  )
}

function Card({ chain, name, nr, leaflet }: { chain: string; name: string; nr: number; leaflet: Leaflet }) {
  const soon = !!leaflet.valid_from && leaflet.valid_from > today()
  const inside = !!leaflet.frame_url || leaflet.pictures.length > 0
  const body = (
    <>
      <Cover name={name} src={leaflet.cover} />
      <span className="mt-2 line-clamp-3 block font-semibold leading-tight">{leaflet.title}</span>
      <span className="mt-1 block text-sm text-ink-soft">
        {soon && <span className="block font-semibold text-sea">Počinje uskoro</span>}
        {leafletDates(leaflet)}
        {!inside && <span className="block">Na stranici lanca</span>}
      </span>
    </>
  )
  return inside ? (
    <Link to={`/letci/${chain}/${nr}`} className="block h-full px-3 py-3 focus-visible:-outline-offset-4">
      {body}
    </Link>
  ) : (
    <a href={leaflet.url} target="_blank" rel="noopener noreferrer" className="block h-full px-3 py-3 focus-visible:-outline-offset-4">
      {body}
    </a>
  )
}

/** The first page, from the chain's site; the chain's name when there is no picture or it does not load. */
function Cover({ name, src }: { name: string; src: string | null }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className="flex aspect-[3/4] items-center justify-center overflow-hidden border border-line bg-card">
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-cover object-top" />
      ) : (
        <span aria-hidden="true" className="px-3 text-center font-display text-2xl font-bold">
          {name}
        </span>
      )}
    </span>
  )
}

function Out({ url, title, about }: { url: string; title: string; about: string }) {
  return (
    <li>
      <a href={url} target="_blank" rel="noopener noreferrer" className="flex min-h-16 items-center justify-between gap-3 px-4 py-2 hover:bg-sea-wash focus-visible:-outline-offset-4">
        <span>
          <span className="block text-lg font-semibold leading-tight">{title}</span>
          <span className="block text-sm text-ink-soft">
            {about}
            <span className="sr-only">, otvara se u novom prozoru</span>
          </span>
        </span>
        <OutIcon />
      </a>
    </li>
  )
}

function OutIcon() {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="shrink-0 text-sea">
      <path d="M10 5H5v14h14v-5M14 4h6v6M20 4l-9 9" />
    </svg>
  )
}
