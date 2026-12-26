import { useState } from 'react'

/** A delete that asks once more in the same place, for things that cannot be brought back. */
export function DeleteButton({ what, label = 'Obriši', onDelete, className = '' }: { what: string; label?: string; onDelete: () => void; className?: string }) {
  const [sure, setSure] = useState(false)
  if (!sure)
    return (
      <button type="button" onClick={() => setSure(true)} className={`min-h-11 min-w-11 font-semibold text-miss underline underline-offset-4 ${className}`}>
        {label}{' '}
        <span className="sr-only">{what}</span>
      </button>
    )
  return (
    <span role="group" aria-label={`Obrisati ${what}?`} className={`flex items-center gap-2 ${className}`}>
      <button type="button" autoFocus onClick={() => setSure(false)} className="min-h-11 rounded-lg border-2 border-sea px-3 font-semibold text-sea">
        Odustani
      </button>
      <button type="button" onClick={onDelete} className="min-h-11 rounded-lg bg-miss px-3 font-semibold text-white">
        Obriši <span className="sr-only">{what}</span>
      </button>
    </span>
  )
}
