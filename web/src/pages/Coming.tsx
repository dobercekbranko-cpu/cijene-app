import { useState } from 'react'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { ErrorNote, PageTitle, Spinner } from '../components/bits'
import { ComingLine } from '../components/ComingSoon'
import { Segments } from '../components/RangeChoice'

const STEP = 40

/** Special offers that start in the next days, from the chains that publish them as text. */
export default function ComingPage() {
  const { api } = useApp()
  const [tries, setTries] = useState(0)
  const [food, setFood] = useState<'food' | 'all'>('food')
  const [shown, setShown] = useState(STEP)
  const state = useAsync((s) => api.comingOffers(s), [tries])
  const all = state.status === 'done' ? state.value.offers : []
  const list = food === 'food' ? all.filter((o) => o.food) : all
  return (
    <div className="flex flex-col gap-5">
      <div>
        <PageTitle>Akcije koje dolaze</PageTitle>
        <p className="mt-2 text-ink-soft">Cijene koje počinju vrijediti sljedećih dana. Zasad ih unaprijed kao popis objavljuje samo Kaufland; za ostale lance pogledajte letke koji počinju uskoro.</p>
        <Segments
          legend="Što prikazati"
          options={[
            { value: 'food', label: 'Hrana i piće' },
            { value: 'all', label: 'Sve' },
          ]}
          value={food}
          onChange={(v) => (setFood(v), setShown(STEP))}
        />
      </div>
      {state.status === 'error' && <ErrorNote message={state.message} onRetry={() => setTries((n) => n + 1)} />}
      {(state.status === 'loading' || state.status === 'idle') && <Spinner label="Učitavam akcije…" />}
      {state.status === 'done' && !list.length && <p>Trenutačno nema najavljenih akcija. Kaufland ih objavljuje nekoliko dana prije početka.</p>}
      {list.length > 0 && (
        <ul className="band-list divide-y divide-line">
          {list.slice(0, shown).map((o, i) => (
            <li key={`${o.chain} ${o.name} ${o.valid_from} ${i}`} className="px-4 py-3">
              <ComingLine o={o} />
            </li>
          ))}
        </ul>
      )}
      {list.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + STEP)} className="min-h-12 w-full rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
          Prikaži još {Math.min(STEP, list.length - shown)}
        </button>
      )}
    </div>
  )
}
