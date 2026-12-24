import { useApp } from '../state/AppState'

/** The plus beside a product. Shows how many are already in the basket. */
export function AddButton({ productKey, name, onAdd, className = '' }: { productKey: string; name: string; onAdd: () => void; className?: string }) {
  const { data } = useApp()
  const qty = data?.list.items.find((i) => i.key === productKey)?.qty
  return (
    <button
      type="button"
      onClick={onAdd}
      aria-label={qty ? `Dodaj još jedan: ${name}. U košarici: ${qty}` : `Dodaj u košaricu: ${name}`}
      className={`relative grid size-12 shrink-0 place-items-center rounded-full border-2 ${
        qty ? 'border-sea bg-sea text-white hover:bg-sea-dark' : 'border-sea bg-card text-sea hover:bg-sea-wash'
      } ${className}`}
    >
      <span aria-hidden="true" className={`num font-bold leading-none ${qty ? 'text-lg' : 'text-2xl'}`}>
        {qty ?? '+'}
      </span>
    </button>
  )
}
