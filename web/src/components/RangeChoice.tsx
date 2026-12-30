import { useId } from 'react'
import type { HistoryDays } from '../api'

const RANGES: { days: HistoryDays; label: string }[] = [
  { days: 30, label: '30 dana' },
  { days: 90, label: '90 dana' },
  { days: 365, label: 'Godina' },
]

/** How far back a chart goes. */
export function RangeChoice({ days, onChange }: { days: HistoryDays; onChange: (d: HistoryDays) => void }) {
  const name = useId()
  return (
    <fieldset className="mt-3">
      <legend className="sr-only">Razdoblje</legend>
      <div className="grid grid-cols-3 rounded-lg border-2 border-ink">
        {RANGES.map((r) => (
          <label
            key={r.days}
            className={`flex min-h-11 cursor-pointer items-center justify-center font-semibold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-sea ${
              days === r.days ? 'bg-ink text-white' : 'text-ink-soft'
            }`}
          >
            <input type="radio" name={name} value={r.days} checked={days === r.days} onChange={() => onChange(r.days)} className="sr-only" />
            {r.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
