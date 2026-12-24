import { useEffect, useRef, type ReactNode } from 'react'
import { formatAmount, formatDateLong, formatEur, distanceFromYou } from '../lib/format'
import type { Store } from '../api'
import { chainColor } from '../lib/chains'

export { chainColor }

/** Big euros, raised cents, as on a shop's label. Screen readers get the plain "1,29 €". */
function Figure({ amount }: { amount: number }) {
  const [euros, cents] = formatAmount(amount).split(',')
  return (
    <>
      <span className="sr-only">{formatEur(amount)}</span>
      <span aria-hidden="true" className="figure">
        {euros}
        <span className="small">
          <span className="cents">{cents}</span>
          <span className="cur">€</span>
        </span>
      </span>
    </>
  )
}

/** The yellow label: only for the cheapest price or a special offer. */
export function ShelfTag({ amount, size = 'md', className = '' }: { amount: number; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const fs = size === 'lg' ? 'text-[5.2rem]' : size === 'md' ? 'text-[2.9rem]' : 'text-[2.1rem]'
  return (
    <span className={`shelf-tag ${fs} ${className}`}>
      <Figure amount={amount} />
    </span>
  )
}

/** A price in a list that is not the winner: the same figures without the yellow label. */
export function PriceFigure({ amount, className = 'text-[2.1rem]' }: { amount: number; className?: string }) {
  return (
    <span className={`inline-flex py-[0.2em] ${className}`}>
      <Figure amount={amount} />
    </span>
  )
}

/** A price inside a sentence. */
export function Price({ amount, className = '' }: { amount: number; className?: string }) {
  return <span className={`num font-bold ${className}`}>{formatEur(amount)}</span>
}

export function ChainName({ code, name, className = '' }: { code: string; name: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 font-bold ${className}`}>
      <span aria-hidden="true" className="inline-block h-[0.9em] w-1.5 rounded-[1px]" style={{ background: chainColor(code) }} />
      {name}
    </span>
  )
}

/** Every price shows the day it was published. */
export function PublishedOn({ date, className = '', start = false }: { date: string; className?: string; start?: boolean }) {
  return (
    <span className={`text-sm text-ink-soft ${className}`}>
      {start ? 'Objavljeno' : 'objavljeno'} {formatDateLong(date)}
    </span>
  )
}

export function StoreLine({ store, showDate = false }: { store: Store; showDate?: boolean }) {
  return (
    <span className="block">
      <ChainName code={store.chain} name={store.chain_name} />
      <span className="block text-ink-soft">
        {store.address}, {store.city}
      </span>
      <span className="block text-sm text-ink-soft">
        {distanceFromYou(store.distance_km, store.location_precision)}
        {store.location_precision === 'town' && <ApproxBadge />}
        {showDate && (
          <>
            {', '}
            <PublishedOn date={store.price_date} className="!text-sm" />
          </>
        )}
      </span>
    </span>
  )
}

export function ApproxBadge() {
  return (
    <span className="ml-1.5 inline-block rounded border border-dashed border-ink-soft px-1.5 text-xs font-semibold text-ink-soft">
      približna lokacija
    </span>
  )
}

export function SampleDataNote({ compact = false }: { compact?: boolean }) {
  return compact ? (
    <span>Primjer podataka: cijene su izmišljene</span>
  ) : (
    <p>Aplikacija trenutno prikazuje primjer podataka. Proizvodi i trgovine izgledaju stvarno, ali cijene su izmišljene.</p>
  )
}

/** Page heading that takes focus after navigation, so screen readers announce the new page. */
export function PageTitle({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  return (
    <h1 ref={ref} tabIndex={-1} className={`h-page ${className}`}>
      {children}
    </h1>
  )
}

export function Stepper({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <div role="group" aria-label={`Količina: ${label}`} className="inline-flex items-center rounded-full border border-line bg-card">
      <button
        type="button"
        className="grid size-11 place-items-center rounded-full text-xl font-bold text-sea hover:bg-sea-wash"
        onClick={() => onChange(value - 1)}
        aria-label={value <= 1 ? `Ukloni ${label}` : `Smanji količinu, ${label}`}
      >
        {value <= 1 ? <TrashIcon /> : '−'}
      </button>
      <span className="num min-w-8 text-center text-lg font-semibold" aria-live="polite">
        {value}
      </span>
      <button
        type="button"
        className="grid size-11 place-items-center rounded-full text-xl font-bold text-sea hover:bg-sea-wash"
        onClick={() => onChange(value + 1)}
        aria-label={`Povećaj količinu, ${label}`}
      >
        +
      </button>
    </div>
  )
}

export function Spinner({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-3 py-6 text-ink-soft">
      <span aria-hidden="true" className="size-5 animate-spin rounded-full border-2 border-line border-t-sea" />
      {label}
    </p>
  )
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-miss/30 bg-miss-wash p-4 text-miss">
      <p className="font-semibold">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-2 min-h-11 font-semibold underline underline-offset-4">
          Pokušaj ponovno
        </button>
      )}
    </div>
  )
}

export function TrashIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  )
}

export function PinIcon({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  )
}
