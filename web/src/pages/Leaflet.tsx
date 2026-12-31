import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { leafletDates } from '../lib/leaflets'
import { ErrorNote, PageTitle, Spinner } from '../components/bits'

/** One leaflet, whole, from the chain's own site: its viewer in a frame, or its pages one under another. */
export default function LeafletPage() {
  const { chain = '', nr = '0' } = useParams()
  const { api } = useApp()
  const [tries, setTries] = useState(0)
  const state = useAsync((s) => api.leaflets(s), [tries])
  if (state.status === 'error') return <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />
  if (state.status !== 'done') return <Spinner label="Učitavam letak…" />
  const from = state.value.chains.find((c) => c.chain === chain)
  const leaflet = from?.leaflets[Number(nr)]
  if (!from || !leaflet)
    return (
      <div className="flex flex-col gap-4">
        <PageTitle>Letak</PageTitle>
        <p>Taj letak više ne vrijedi.</p>
        <Link to="/letci" className="font-semibold text-sea underline">
          Svi letci
        </Link>
      </div>
    )
  const name = `${from.chain_name}: ${leaflet.title}`
  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageTitle>{name}</PageTitle>
        <p className="mt-1 text-ink-soft">{leafletDates(leaflet)}</p>
        <p className="mt-2 flex flex-wrap gap-x-5">
          <a href={leaflet.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-sea underline">
            Otvori na stranici lanca
            <span className="sr-only">, u novom prozoru</span>
          </a>
          <Link to={`/akcije?lanac=${encodeURIComponent(from.chain)}`} className="inline-flex min-h-11 items-center font-semibold text-sea underline">
            Akcije iz cjenika
          </Link>
        </p>
      </div>
      {leaflet.frame_url ? (
        <iframe
          src={leaflet.frame_url}
          title={`Letak, ${name}`}
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms"
          allow="fullscreen"
          className="-mx-4 h-[calc(100dvh-12rem)] min-h-96 w-[calc(100%+2rem)] border-y border-line bg-card"
        />
      ) : (
        <ol className="-mx-4 flex flex-col gap-2">
          {leaflet.pictures.map((src, i) => (
            <li key={src}>
              <img src={src} alt={`${name}, stranica ${i + 1}`} loading={i < 2 ? 'eager' : 'lazy'} decoding="async" referrerPolicy="no-referrer" className="block min-h-40 w-full bg-card" />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
