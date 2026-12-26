import { Link } from 'react-router'
import { useApp } from '../state/AppState'
import { PageTitle, Spinner } from '../components/bits'
import { Ingredients } from '../components/Ingredients'
import { Portions } from '../components/Portions'
import type { PlanSetting } from '../storage/profileStore'
import { DAYS, dishesOf, fillPlan, planOf, today, withDay } from '../lib/plan'
import { recipeById, RECIPES } from '../lib/recipes'

const BY_NAME = [...RECIPES].sort((a, b) => a.name.localeCompare(b.name, 'hr'))

/** One dish for each day, and one shopping list for all of them. Kept on this device. */
export default function WeekPlanPage() {
  const { data, setSettings } = useApp()
  if (!data) return <Spinner label="Učitavam…" />
  const plan = planOf(data.settings)
  const change = (fn: (p: PlanSetting) => PlanSetting) => setSettings((s) => ({ plan: fn(planOf(s)) }))
  const dishes = dishesOf(plan)
  const now = today()

  return (
    <div className="flex flex-col gap-6">
      <div>
        <PageTitle>Tjedni plan</PageTitle>
        <p className="mt-2 text-ink-soft">Odaberite jelo za svaki dan, pa sve sastojke dodajte na popis odjednom. Plan ostaje na ovom uređaju.</p>
        <Link to="/recepti" className="inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
          Pregledaj recepte
        </Link>
      </div>
      <Portions value={plan.portions} onChange={(portions) => change((p) => ({ ...p, portions }))} />
      <div className="flex flex-col gap-2.5">
        <ul aria-label="Dani" className="band-list divide-y divide-line">
          {DAYS.map((day, i) => {
            const recipe = recipeById(plan.days[i] ?? '')
            return (
              <li key={day} className="px-4 py-3">
                <label className="font-semibold">
                  {day}
                  {i === now && <span className="font-normal text-ink-soft">, danas</span>}
                  <select
                    value={recipe?.id ?? ''}
                    onChange={(e) => change((p) => withDay(p, i, e.target.value || null))}
                    className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal"
                  >
                    <option value="">Bez plana</option>
                    {BY_NAME.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}, {r.minutes} min
                      </option>
                    ))}
                  </select>
                </label>
                {recipe && (
                  <Link to={`/recepti/${recipe.id}`} className="inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
                    Otvori recept<span className="sr-only">: {recipe.name}</span>
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
        <div className="flex flex-wrap gap-2.5 [&>*]:grow">
          {dishes.length < DAYS.length && (
            <button type="button" onClick={() => change((p) => fillPlan(p))} className="min-h-12 rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
              {dishes.length ? 'Popuni prazne dane' : 'Predloži cijeli tjedan'}
            </button>
          )}
          {dishes.length > 0 && (
            <button type="button" onClick={() => change((p) => ({ ...p, days: DAYS.map(() => null) }))} className="min-h-12 rounded-lg border-2 border-miss px-4 font-semibold text-miss">
              Isprazni plan
            </button>
          )}
        </div>
      </div>
      {dishes.length > 0 && (
        <section aria-labelledby="all-h" className="flex flex-col gap-3">
          <h2 id="all-h" className="h-part">
            Sastojci za cijeli tjedan
          </h2>
          <p className="-mt-1 text-ink-soft">Isti sastojci su zbrojeni. Svježe meso i ribu za kraj tjedna kupite kasnije ili zamrznite isti dan.</p>
          <Ingredients dishes={dishes} action="Dodaj sve na popis" />
        </section>
      )}
    </div>
  )
}
