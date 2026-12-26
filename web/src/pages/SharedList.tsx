import { useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useApp } from '../state/AppState'
import { decodeShared } from '../lib/share'
import { isFree, MAX_BASKET_ITEMS, MAX_FREE_ITEMS, mergeLists } from '../lib/basket'
import { plural } from '../lib/format'
import { PageTitle, Spinner } from '../components/bits'

/** A basket someone sent as a link. Nothing changes on this device until a button is pressed. */
export default function SharedListPage() {
  const { popis = '' } = useParams()
  const { data, replaceList } = useApp()
  const navigate = useNavigate()
  const shared = useMemo(() => decodeShared(popis), [popis])
  if (!data) return <Spinner label="Učitavam…" />

  if (!shared)
    return (
      <div className="flex flex-col gap-3">
        <PageTitle>Ovaj popis se ne može otvoriti</PageTitle>
        <p>Poveznica je oštećena ili nije cijela. Zamolite pošiljatelja da je pošalje ponovno.</p>
        <Link to="/" className="min-h-11 content-center font-semibold text-sea underline underline-offset-4">
          Na početnu
        </Link>
      </div>
    )

  const { items, name } = shared
  const free = items.filter(isFree).length
  const priced = items.length - free
  const counts = [
    priced && `${priced} ${plural(priced, 'proizvod', 'proizvoda', 'proizvoda')}`,
    free && `${free} ${plural(free, 'stavka', 'stavke', 'stavki')} bez cijene`,
  ].filter(Boolean)
  const mine = data.list.items
  const { items: merged, left } = mergeLists(mine, items)
  const use = (list: typeof items) => {
    replaceList(list)
    navigate('/kosarica')
  }
  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageTitle>Podijeljeni popis</PageTitle>
        {name && <p className="mt-1 break-words text-lg font-semibold">{name}</p>}
        <p className="mt-1 text-ink-soft">
          {counts.join(' i ')}.{priced > 0 && ' Cijene ćemo izračunati za trgovine u vašoj blizini.'}
        </p>
      </div>
      <ul className="band-list divide-y divide-line">
        {items.map((i) => (
          <li key={i.key} className="flex justify-between gap-3 px-4 py-2.5">
            <span className="min-w-0 break-words font-medium">
              {i.name}
              {isFree(i) && <span className="block text-sm font-normal text-ink-soft">bez cijene</span>}
              {i.match === 'similar' && <span className="block text-sm font-normal text-sea">ili sličan</span>}
            </span>
            <span className="num shrink-0">{i.qty} kom.</span>
          </li>
        ))}
      </ul>
      {mine.length > 0 && (
        <>
          <button type="button" onClick={() => use(merged)} className="min-h-12 rounded-lg bg-sea px-5 font-semibold text-white hover:bg-sea-dark">
            Dodaj u moju košaricu
          </button>
          {left > 0 && <p className="-mt-2 text-sm text-ink-soft">Košarica prima najviše {MAX_BASKET_ITEMS} proizvoda i {MAX_FREE_ITEMS} stavki bez cijene. Neće stati: {left}.</p>}
        </>
      )}
      <button
        type="button"
        onClick={() => use(items)}
        className={mine.length ? 'min-h-12 rounded-lg border-2 border-miss px-5 font-semibold text-miss' : 'min-h-12 rounded-lg bg-sea px-5 font-semibold text-white hover:bg-sea-dark'}
      >
        {mine.length ? `Zamijeni moju košaricu (obriši ${mine.length} ${plural(mine.length, 'stavku', 'stavke', 'stavki')})` : 'Stavi u moju košaricu'}
      </button>
    </div>
  )
}
