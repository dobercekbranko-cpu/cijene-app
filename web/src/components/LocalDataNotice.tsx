import { Link } from 'react-router'
import { isNative } from '../lib/native'
import { useApp } from '../state/AppState'

/**
 * The friendly warning that lists live only on this device.
 * "full" is the whole explanation (Moji podaci page). "compact" stands under the basket's heading:
 * the warning itself until the person has read it, then a short reminder.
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
  if (variant === 'compact') {
    const seen = !!data.settings.localDataNoticeSeenAt
    return (
      <p className="mt-2 text-sm text-ink-soft">
        {seen ? 'Spremljeno samo na ovom uređaju.' : `Košarica je spremljena samo na ovom uređaju i nestaje ako obrišete ${isNative ? 'aplikaciju' : 'podatke preglednika'}.`}{' '}
        <Link to="/ja" className="font-semibold text-sea underline underline-offset-4">
          Više o tome
        </Link>
        {!seen && (
          <>
            {' '}
            <button type="button" onClick={markNoticeSeen} className="min-h-11 px-1 font-semibold text-sea underline underline-offset-4">
              Razumijem
            </button>
          </>
        )}
      </p>
    )
  }

  return (
    <aside aria-labelledby="notice-h" className="band">
      <h2 id="notice-h" className="h-part">
        Vaša košarica je samo na ovom uređaju
      </h2>
      <p className="mt-1">
        Popis i postavke spremamo u {isNative ? 'ovu aplikaciju' : 'ovaj preglednik'}, pa ih nećete vidjeti na drugom uređaju, a nestat će ako obrišete {isNative ? 'aplikaciju' : 'podatke preglednika'}.
      </p>
    </aside>
  )
}
