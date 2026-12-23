import { useId } from 'react'
import { useApp } from '../state/AppState'
import type { ListItem } from '../lib/basket'

/** Change a basket item between "only this product" and "any similar" later on. Only for products with a similar group. */
export function MatchSwitch({ item, tone = 'light' }: { item: ListItem; tone?: 'light' | 'dark' }) {
  const { setItemMatch } = useApp()
  const id = useId()
  if (!item.group) return null
  const similar = item.match === 'similar'
  return (
    <label
      htmlFor={id}
      className={`flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold ${tone === 'dark' ? 'text-white' : 'text-ink'}`}
    >
      <input
        id={id}
        type="checkbox"
        checked={similar}
        onChange={(e) => setItemMatch(item.key, e.target.checked ? 'similar' : 'exact')}
        className="size-6 shrink-0 accent-[var(--color-sea)]"
      />
      <span>
        Može i sličan proizvod
        <span className={`block text-xs font-normal ${tone === 'dark' ? 'text-white/75' : 'text-ink-soft'}`}>
          {similar ? 'Svaka trgovina daje svoj najjeftiniji sličan.' : 'Sada: samo ovaj proizvod.'}
        </span>
      </span>
    </label>
  )
}
