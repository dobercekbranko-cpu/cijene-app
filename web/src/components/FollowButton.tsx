import { useApp } from '../state/AppState'
import type { ProductKey } from '../api'

/** Follow a product's price. Followed products and what changed stand on their own page. */
export function FollowButton({ productKey, name, size, price, className = '' }: { productKey: ProductKey; name: string; size: string | null; price: number | null; className?: string }) {
  const { data, toggleFollow } = useApp()
  const on = data?.settings.followed?.some((f) => f.key === productKey) ?? false
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => toggleFollow({ key: productKey, name, size, price })}
      className={`flex min-h-12 items-center justify-center gap-2 rounded-lg border-2 border-sea px-4 font-semibold ${on ? 'bg-sea-wash text-sea' : 'text-sea hover:bg-sea-wash'} ${className}`}
    >
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
        <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z" />
      </svg>
      {on ? 'Cijena se prati' : 'Prati cijenu'}
    </button>
  )
}
