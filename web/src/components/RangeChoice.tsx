import { useId } from 'react'
import type { HistoryDays } from '../api'

/** A few choices side by side, one of them on. */
export function Segments<T extends string | number>({ legend, options, value, onChange }: { legend: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const name = useId()
  return (
    <fieldset className="mt-3">
      <legend className="sr-only">{legend}</legend>
      <div className="grid auto-cols-fr grid-flow-col rounded-lg border-2 border-ink">
        {options.map((r) => (
          <label
            key={r.value}
            className={`flex min-h-11 cursor-pointer items-center justify-center px-1 text-center font-semibold leading-tight has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-sea ${
              value === r.value ? 'bg-ink text-white' : 'text-ink-soft'
            }`}
          >
            <input type="radio" name={name} value={r.value} checked={value === r.value} onChange={() => onChange(r.value)} className="sr-only" />
            {r.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

const RANGES: { value: HistoryDays; label: string }[] = [
  { value: 30, label: '30 dana' },
  { value: 90, label: '90 dana' },
  { value: 365, label: 'Godina' },
]

/** How far back a chart goes. */
export function RangeChoice({ days, onChange, most = 365 }: { days: HistoryDays; onChange: (d: HistoryDays) => void; most?: HistoryDays }) {
  return <Segments legend="Razdoblje" options={RANGES.filter((r) => r.value <= most)} value={days} onChange={onChange} />
}
