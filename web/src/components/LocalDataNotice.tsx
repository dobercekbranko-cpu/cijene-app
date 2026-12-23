import { Link } from 'react-router'
import { useApp } from '../state/AppState'

/**
 * The friendly warning that lists live only on this device.
 * "full" always shows (Moji podaci page). "compact" shows until the person closes it once.
 */
export function LocalDataNotice({ variant = 'compact' }: { variant?: 'compact' | 'full' }) {
  const { data, storageError, markNoticeSeen } = useApp()
  if (!data) return null
  if (storageError) {
    return (
      <aside role="alert" className="rounded-xl border-2 border-miss bg-miss-wash p-4 text-miss">
        <p className="font-semibold">{storageError}</p>
      </aside>
    )
  }
  if (variant === 'compact' && data.settings.localDataNoticeSeenAt) return null

  return (
    <aside aria-labelledby="notice-h" className="rounded-xl border border-sea/30 bg-sea-wash p-4">
      <h2 id="notice-h" className="font-display text-lg font-bold">
        Vaša košarica je samo na ovom uređaju
      </h2>
      <p className="mt-1">
        Ne trebate račun. Popis i postavke spremamo u ovaj preglednik, pa ih nećete vidjeti na drugom uređaju, a nestat će ako obrišete podatke preglednika.
        {variant === 'full' && ' Prijava Google računom, kojom ćete ih moći sačuvati, stiže uskoro.'}
      </p>
      {variant === 'compact' && (
        <div className="mt-2 flex flex-wrap gap-x-5">
          <button type="button" onClick={markNoticeSeen} className="min-h-11 font-semibold text-sea underline underline-offset-4">
            Razumijem
          </button>
          <Link to="/ja" className="flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
            Više o tome
          </Link>
        </div>
      )}
    </aside>
  )
}
