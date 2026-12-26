import { plural } from '../lib/format'
import { clampPortions, MAX_PORTIONS } from '../lib/recipes'

/** For how many people: minus, the number, plus. */
export function Portions({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const button = 'grid size-12 shrink-0 place-items-center rounded-full border-2 border-sea bg-card text-2xl font-bold text-sea hover:bg-sea-wash disabled:border-line disabled:text-ink-soft disabled:hover:bg-card'
  return (
    <div role="group" aria-label="Broj osoba" className="flex items-center gap-3">
      <button type="button" disabled={value <= 1} onClick={() => onChange(clampPortions(value - 1))} aria-label="Jedna osoba manje" className={button}>
        −
      </button>
      <span aria-live="polite" className="num min-w-20 text-center text-lg font-semibold">
        {value} {plural(value, 'osoba', 'osobe', 'osoba')}
      </span>
      <button type="button" disabled={value >= MAX_PORTIONS} onClick={() => onChange(clampPortions(value + 1))} aria-label="Jedna osoba više" className={button}>
        +
      </button>
    </div>
  )
}
