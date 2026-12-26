import { useState } from 'react'
import { Link } from 'react-router'
import { PageTitle } from '../components/bits'
import { isQuick, marks, RECIPES, type Recipe } from '../lib/recipes'

const FILTERS: { name: string; fits: (r: Recipe) => boolean }[] = [
  { name: 'Do 30 minuta', fits: isQuick },
  { name: 'Bez mesa', fits: (r) => r.has === null },
  { name: 'Za djecu', fits: (r) => !!r.kids },
  { name: 'S ribom', fits: (r) => r.has === 'riba' },
]

/** Everyday dishes whose ingredients go on the shopping list with one button. */
export default function RecipesPage() {
  const [on, setOn] = useState<string[]>([])
  const shown = RECIPES.filter((r) => FILTERS.every((f) => !on.includes(f.name) || f.fits(r)))
  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageTitle>Recepti</PageTitle>
        <p className="mt-2 text-ink-soft">Jednostavna jela za svaki dan. Odaberite jelo, a sastojke dodajte na popis za kupnju.</p>
      </div>
      <Link to="/tjedni-plan" className="flex min-h-12 items-center justify-center rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
        Složi tjedni plan
      </Link>
      <div role="group" aria-label="Prikaži samo" className="flex flex-wrap gap-2">
        {FILTERS.map(({ name }) => {
          const active = on.includes(name)
          return (
            <button
              key={name}
              type="button"
              aria-pressed={active}
              onClick={() => setOn(active ? on.filter((x) => x !== name) : [...on, name])}
              className={`min-h-11 rounded-full border-2 px-4 font-semibold ${active ? 'border-sea bg-sea text-white' : 'border-line bg-card text-ink hover:border-sea'}`}
            >
              {name}
            </button>
          )
        })}
      </div>
      <p role="status" className="sr-only">
        Broj recepata: {shown.length}
      </p>
      {shown.length === 0 ? (
        <div className="band">
          <p className="font-semibold">Nijedan recept ne odgovara svim oznakama.</p>
          <button type="button" onClick={() => setOn([])} className="mt-1 min-h-11 font-semibold text-sea underline underline-offset-4">
            Prikaži sve recepte
          </button>
        </div>
      ) : (
        <ul aria-label="Recepti" className="band-list">
          {shown.map((r) => (
            <li key={r.id} className="on-shelf">
              <Link to={`/recepti/${r.id}`} className="block px-4 py-3 hover:text-sea focus-visible:-outline-offset-4">
                <span className="block text-lg font-bold leading-tight">{r.name}</span>
                <span className="mt-0.5 block leading-snug text-ink-soft">{r.about}</span>
                <span className="num mt-1 block text-sm font-semibold">{[`${r.minutes} min`, ...marks(r)].join(', ')}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
