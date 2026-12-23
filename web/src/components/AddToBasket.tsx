import { useEffect, useRef, useState } from 'react'
import { useApp } from '../state/AppState'
import type { MatchMode } from '../api'
import type { NewListItem } from '../lib/basket'

type Pending = NewListItem & { group: string | null; groupLabel?: string | null }

/**
 * Adding to the basket. When the product has a similar group, ask every time:
 * "Samo ovaj proizvod" or "Bilo koji sličan".
 * Without a group the product is added as exact straight away.
 */
export function useAddToBasket() {
  const { addItem } = useApp()
  const [pending, setPending] = useState<Pending | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  function request(item: Pending) {
    setMessage(null)
    if (!item.group) {
      setMessage(addItem({ key: item.key, name: item.name, size: item.size, qty: item.qty, group: null, match: 'exact' }))
      return
    }
    setPending(item)
  }

  function choose(match: MatchMode | null) {
    if (pending && match) setMessage(addItem({ key: pending.key, name: pending.name, size: pending.size, qty: pending.qty, group: pending.group, match }))
    setPending(null)
  }

  const dialog = <MatchDialog item={pending} onChoose={choose} />
  return { request, dialog, message }
}

function MatchDialog({ item, onChoose }: { item: Pending | null; onChoose: (m: MatchMode | null) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (item && !d.open) d.showModal()
    if (!item && d.open) d.close()
  }, [item])

  return (
    <dialog
      ref={ref}
      onClose={() => onChoose(null)}
      aria-labelledby="match-h"
      aria-describedby="match-d"
      className="m-0 mt-auto w-full max-w-none rounded-t-2xl bg-card p-0 text-ink shadow-2xl sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      {item && (
        <div className="flex flex-col gap-4 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <h2 id="match-h" className="font-display text-2xl font-bold">
            Što stavljamo u košaricu?
          </h2>
          <p id="match-d" className="-mt-2 text-ink-soft">
            {item.name}
          </p>
          <button
            type="button"
            onClick={() => onChoose('exact')}
            className="flex min-h-16 flex-col items-start justify-center rounded-xl border-2 border-ink px-4 py-3 text-left hover:bg-sea-wash"
          >
            <span className="text-lg font-bold">Samo ovaj proizvod</span>
            <span className="text-sm text-ink-soft">Uspoređujemo samo trgovine koje imaju baš njega.</span>
          </button>
          <button
            type="button"
            onClick={() => onChoose('similar')}
            className="flex min-h-16 flex-col items-start justify-center rounded-xl border-2 border-sea bg-sea-wash px-4 py-3 text-left hover:bg-sea hover:text-white"
          >
            <span className="text-lg font-bold">Bilo koji sličan</span>
            {item.groupLabel && <span className="font-semibold">{item.groupLabel}</span>}
            <span className="text-sm">
              Svaka trgovina daje svoj najjeftiniji sličan proizvod: iste vrste, pakiranje otprilike iste veličine, uspoređeno po kilogramu, litri ili komadu.
              Nikad ne miješamo bio, bez laktoze, dijetne ili aromatizirane s običnima.
            </span>
          </button>
          <button type="button" onClick={() => onChoose(null)} className="min-h-11 font-semibold text-sea">
            Odustani
          </button>
        </div>
      )}
    </dialog>
  )
}
