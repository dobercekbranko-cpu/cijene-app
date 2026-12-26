import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useApp } from '../state/AppState'
import { PageTitle, Spinner } from '../components/bits'
import { Ingredients } from '../components/Ingredients'
import { Portions } from '../components/Portions'
import { DAYS, planOf, withDay } from '../lib/plan'
import { marks, PORTIONS, recipeById, type Recipe } from '../lib/recipes'

export default function RecipePage() {
  const { id = '' } = useParams()
  const { data } = useApp()
  const recipe = recipeById(id)
  if (!recipe)
    return (
      <div className="flex flex-col gap-3">
        <PageTitle>Ovaj recept ne postoji</PageTitle>
        <Link to="/recepti" className="min-h-11 content-center font-semibold text-sea underline underline-offset-4">
          Svi recepti
        </Link>
      </div>
    )
  if (!data) return <Spinner label="Učitavam…" />
  return <Dish key={id} recipe={recipe} />
}

function Dish({ recipe }: { recipe: Recipe }) {
  const { data } = useApp()
  const [portions, setPortions] = useState(planOf(data?.settings).portions)
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link to="/recepti" className="inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
          Svi recepti
        </Link>
        <PageTitle>{recipe.name}</PageTitle>
        <p className="mt-2 text-ink-soft">{recipe.about}</p>
        <p className="num mt-1 font-semibold">{[`${recipe.minutes} min`, ...marks(recipe)].join(', ')}</p>
      </div>
      <section aria-labelledby="ingredients-h" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 id="ingredients-h" className="h-part">
            Sastojci
          </h2>
          <Portions value={portions} onChange={setPortions} />
        </div>
        <Ingredients dishes={[{ recipe, portions }]} action="Dodaj na popis" />
      </section>
      <section aria-labelledby="steps-h" className="flex flex-col gap-2">
        <h2 id="steps-h" className="h-part">
          Priprema
        </h2>
        {portions !== PORTIONS && <p className="text-ink-soft">Količine vode i ulja u koracima napisane su za {PORTIONS} osobe, pa ih prilagodite. Ako kuhate drukčiju količinu, i vrijeme može biti drukčije.</p>}
        <ol className="band-list divide-y divide-line">
          {recipe.steps.map((s, i) => (
            <li key={i} className="flex gap-3 px-4 py-3">
              <span aria-hidden="true" className="num w-6 shrink-0 text-xl font-bold leading-tight text-sea">
                {i + 1}
              </span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
        <p className="text-sm text-ink-soft">Ostatke spremite u hladnjak u roku od 2 sata, pojedite u roku od 2 dana i prije jela dobro podgrijte.</p>
      </section>
      <PutInWeek recipe={recipe} />
    </div>
  )
}

function PutInWeek({ recipe }: { recipe: Recipe }) {
  const { data, setSettings } = useApp()
  const plan = planOf(data?.settings)
  const [day, setDay] = useState(Math.max(0, plan.days.indexOf(null)))
  const there = recipeById(plan.days[day] ?? '')
  const planned = DAYS.filter((_, i) => plan.days[i] === recipe.id)
  return (
    <section aria-labelledby="week-h" className="band flex flex-col gap-3">
      <h2 id="week-h" className="h-part">
        Tjedni plan
      </h2>
      <label className="font-semibold">
        Dan
        <select value={day} onChange={(e) => setDay(Number(e.target.value))} className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal">
          {DAYS.map((d, i) => (
            <option key={d} value={i}>
              {d}
            </option>
          ))}
        </select>
      </label>
      {there && there.id !== recipe.id && <p className="-mt-1 text-sm text-ink-soft">Taj dan je već planirano: {there.name}. Novi izbor će ga zamijeniti.</p>}
      <button
        type="button"
        disabled={there?.id === recipe.id}
        onClick={() => setSettings((s) => ({ plan: withDay(planOf(s), day, recipe.id) }))}
        className="min-h-12 rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash disabled:border-line disabled:text-ink-soft"
      >
        {there?.id === recipe.id ? 'Jelo je u planu' : 'Stavi u tjedni plan'}
      </button>
      <p role="status" className={planned.length ? '' : 'sr-only'}>
        {planned.length > 0 && <>U planu: {planned.join(', ').toLowerCase()}. </>}
        {planned.length > 0 && (
          <Link to="/tjedni-plan" className="inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
            Otvori tjedni plan
          </Link>
        )}
      </p>
    </section>
  )
}
