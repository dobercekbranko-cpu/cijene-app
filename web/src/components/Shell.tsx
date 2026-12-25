import { useState, type ReactNode } from 'react'
import { NavLink } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { itemCount } from '../lib/basket'
import { formatDateLong } from '../lib/format'
import { LocationDialog } from './LocationDialog'
import { PinIcon } from './bits'

export function Shell({ children }: { children: ReactNode }) {
  const { data, api, meta } = useApp()
  const [locOpen, setLocOpen] = useState(false)
  const count = data ? itemCount(data.list.items) : 0
  const place = data?.settings.place
  const near = useNear()

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col bg-paper sm:border-x sm:border-line">
      <a href="#sadrzaj" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-card focus:p-3">
        Preskoči na sadržaj
      </a>

      <header className="sticky top-0 z-30 border-b border-line bg-card pt-[env(safe-area-inset-top)]">
        {api.isSample && (
          <p className="bg-tag px-4 py-1 text-center text-sm font-semibold text-tag-ink">Primjer podataka: cijene su izmišljene</p>
        )}
        <div className="flex items-center gap-3 px-4 py-1.5">
          <span className="shelf-tag font-display text-[1.7rem] font-extrabold leading-[0.8]" aria-hidden="true">
            cijene
          </span>
          <button
            type="button"
            onClick={() => setLocOpen(true)}
            className="-mr-2 ml-auto flex min-h-11 max-w-[72%] items-center gap-1.5 rounded-lg px-2 text-left hover:bg-sea-wash"
          >
            <PinIcon className="shrink-0 text-sea" />
            <span className="sr-only">Lokacija: </span>
            <span className="truncate font-bold underline decoration-sea decoration-2 underline-offset-4">{place?.label ?? '…'}</span>
            <span className="num shrink-0 text-ink-soft">{near?.stores ? 'moje trgovine' : `do ${data?.settings.radiusKm ?? 3} km${near?.chains ? ', moji lanci' : ''}`}</span>
            <span className="sr-only">. Promijeni</span>
          </button>
        </div>
      </header>

      <main id="sadrzaj" className="flex-1 px-4 pb-6 pt-5">
        {children}
      </main>

      <footer className="px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-2 text-sm text-ink-soft">
        <p>
          <strong className="font-semibold text-ink">Podaci: Cijene.dev.</strong> Cijene su iz službenih cjenika trgovina{meta && <> (zadnji od {formatDateLong(meta.latest_price_date)})</>}. Na blagajni može biti drukčije.
        </p>
        {api.isSample && <p className="font-semibold text-ink">Prikazan je primjer podataka, ne stvarne cijene.</p>}
      </footer>

      <nav
        aria-label="Glavni izbornik"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-5">
          <Tab to="/" label="Traži" icon={<SearchIcon />} end />
          <Tab to="/akcije" label="Akcije" icon={<OfferIcon />} />
          <Tab to="/kosarica" label="Košarica" icon={<BasketIcon />} badge={count} />
          <Tab to="/karta" label="Karta" icon={<MapIcon />} />
          <Tab to="/ja" label="Moje" icon={<PersonIcon />} />
        </ul>
      </nav>

      <LocationDialog open={locOpen} onClose={() => setLocOpen(false)} />
    </div>
  )
}

function Tab({ to, label, icon, badge, end }: { to: string; label: string; icon: ReactNode; badge?: number; end?: boolean }) {
  return (
    <li>
      <NavLink
        to={to}
        end={end}
        className={({ isActive }) =>
          `relative flex min-h-16 flex-col items-center justify-center gap-0.5 text-[0.78rem] font-semibold ${
            isActive ? 'text-sea' : 'text-ink-soft hover:text-ink'
          }`
        }
      >
        {({ isActive }) => (
          <>
            <span aria-hidden="true" className={`absolute inset-x-5 top-0 h-1 rounded-b ${isActive ? 'bg-sea' : 'bg-transparent'}`} />
            <span className="relative">
              {icon}
              {badge ? (
                <span aria-hidden="true" className="num absolute -right-3 -top-1.5 min-w-5 rounded-full bg-tag px-1 text-center text-xs font-bold text-tag-ink">
                  {badge}
                </span>
              ) : null}
            </span>
            <span>
              {label}
              {badge ? <span className="sr-only">, {badge} kom.</span> : null}
            </span>
          </>
        )}
      </NavLink>
    </li>
  )
}

const ic = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
const SearchIcon = () => (
  <svg {...ic}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.2-4.2" />
  </svg>
)
const BasketIcon = () => (
  <svg {...ic}>
    <path d="M3 9h18l-1.6 9.2a2 2 0 0 1-2 1.8H6.6a2 2 0 0 1-2-1.8L3 9zM8 9l3-5M16 9l-3-5" />
  </svg>
)
const MapIcon = () => (
  <svg {...ic}>
    <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" />
  </svg>
)
const OfferIcon = () => (
  <svg {...ic}>
    <path d="M12.5 3.5H20V11l-8.7 8.7a1.8 1.8 0 0 1-2.6 0l-4.9-4.9a1.8 1.8 0 0 1 0-2.6z" />
    <circle cx="16" cy="7.5" r="0.9" fill="currentColor" />
  </svg>
)
const PersonIcon = () => (
  <svg {...ic}>
    <circle cx="12" cy="8" r="3.8" />
    <path d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4" />
  </svg>
)
