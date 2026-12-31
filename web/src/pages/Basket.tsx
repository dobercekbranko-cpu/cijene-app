import { HoursCredit, OpenHours } from '../components/OpenHours'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { isFree, itemCount, summarize, type ListItem } from '../lib/basket'
import { distanceFromYou, formatEur, formatSize, plural, sizeNote } from '../lib/format'
import { AddFree } from '../components/AddFree'
import { ListSwitcher } from '../components/ListSwitcher'
import { MatchSwitch } from '../components/MatchSwitch'
import { SplitCard } from '../components/SplitCard'
import { CountryBasket } from '../components/CountryBasket'
import { ComingSoon } from '../components/ComingSoon'
import { ShareButton } from '../components/ShareButton'
import { GroupedStores } from '../components/StoreGroups'
import { LocalDataNotice } from '../components/LocalDataNotice'
import { groupStores } from '../lib/groupStores'
import { ChainName, ErrorNote, PageTitle, PriceFigure, PublishedOn, ShelfTag, Spinner, Stepper } from '../components/bits'
import { directionsUrl } from '../lib/directions'
import type { StoreBasket } from '../api'

export default function BasketPage() {
  const { data, setItemQty, clearList, undoRemove } = useApp()
  const items = data?.list.items ?? []
  const priced = items.filter((i) => !isFree(i))
  const free = items.filter(isFree)
  // The last removal, until the next one: the list as it was, and what went (null = everything).
  const [removed, setRemoved] = useState<{ list: string; before: ListItem[]; item: ListItem | null } | null>(null)
  const undo = removed && removed.list === data?.list.id && !(removed.item ? items.some((i) => i.key === removed.item!.key) : items.length) ? removed : null

  function change(item: ListItem, qty: number) {
    if (qty <= 0) setRemoved({ list: data!.list.id, before: items, item })
    setItemQty(item.key, qty)
  }
  const undoRow = undo && <Undo what={undo.item?.name ?? null} onUndo={() => (undoRemove(undo.before), setRemoved(null))} />

  /** The rows of one part, with the way back where the removed row was. */
  function rows(part: ListItem[], ofPart: (i: ListItem) => boolean) {
    const list = part.map((i) => <Row key={i.key} item={i} onQty={(n) => change(i, n)} />)
    if (undo?.item && ofPart(undo.item)) list.splice(undo.before.filter(ofPart).findIndex((i) => i.key === undo.item!.key), 0, <li key={`undo ${undo.item.key}`}>{undoRow}</li>)
    return list
  }
  const pricedRows = rows(priced, (i) => !isFree(i))
  const freeRows = rows(free, isFree)

  return (
    <div className="flex flex-col gap-5">
      <div>
        <PageTitle>{data && data.lists.length > 1 ? data.list.name : 'Košarica'}</PageTitle>
        <LocalDataNotice />
        <ListSwitcher />
      </div>

      {items.length === 0 && (
        <div className="band">
          <p className="h-part">Košarica je prazna</p>
          {undoRow}
          <p className="mt-1 text-ink-soft">Dodajte proizvode koje kupujete, a mi ćemo izračunati gdje je cijela košarica najjeftinija.</p>
          <Link to="/" className="mt-4 flex min-h-13 items-center justify-center rounded-lg bg-sea px-5 text-lg font-bold text-white hover:bg-sea-dark">
            Potraži proizvode
          </Link>
        </div>
      )}
      {items.length > 0 && pricedRows.length > 0 && (
        <section aria-labelledby="items-h">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 id="items-h" className="h-part">
              {priced.length} {plural(priced.length, 'proizvod', 'proizvoda', 'proizvoda')}, {itemCount(priced)} kom.
            </h2>
            <ClearButton onClear={() => (setRemoved({ list: data!.list.id, before: items, item: null }), clearList())} />
          </div>
          <ul className="band-list divide-y divide-line">{pricedRows}</ul>
        </section>
      )}
      <section aria-labelledby="free-h">
        <div className="flex items-baseline justify-between">
          <h2 id="free-h" className="h-part">
            {free.length ? 'Dopisano, bez cijene' : 'Dopišite na popis'}
          </h2>
          {items.length > 0 && pricedRows.length === 0 && <ClearButton onClear={() => (setRemoved({ list: data!.list.id, before: items, item: null }), clearList())} />}
        </div>
        <p className="mb-2 mt-1 text-sm text-ink-soft">
          {free.length ? 'Ove stavke ne ulaze u zbroj košarice.' : 'Za stvari bez određenog proizvoda. Ne ulaze u zbroj košarice.'}
        </p>
        {items.length > 0 && freeRows.length > 0 && <ul className="band-list mb-3 divide-y divide-line">{freeRows}</ul>}
        <AddFree />
      </section>
      {items.length > 0 && (
        <>
          <Link to="/u-trgovini" className="flex min-h-13 items-center justify-center rounded-lg bg-sea px-5 text-lg font-bold text-white hover:bg-sea-dark">
            Krećem u kupnju
          </Link>
          <ComingSoon keys={priced.map((i) => i.key)} />
          {priced.length > 0 ? <Comparison items={priced} freeCount={free.length} /> : <p className="band">Dodajte barem jedan proizvod s cijenom i usporedit ćemo trgovine.</p>}
          <ShareButton items={items} name={data!.lists.length > 1 ? data!.list.name : ''} />
        </>
      )}
    </div>
  )
}

function Row({ item: i, onQty }: { item: ListItem; onQty: (n: number) => void }) {
  return (
    <li className="px-4 py-2.5">
      <div className="flex items-center gap-3">
        {isFree(i) ? (
          <span className="min-w-0 flex-1 break-words py-1 font-medium leading-snug">{i.name}</span>
        ) : (
          <Link to={`/proizvod/${encodeURIComponent(i.key)}`} className="min-w-0 flex-1 py-1 font-medium leading-snug hover:text-sea">
            {i.name}
            <span className="font-normal text-ink-soft">{sizeNote(i.name, i.size)}</span>
            {i.match === 'similar' && <span className="block text-sm font-normal text-sea">ili sličan</span>}
          </Link>
        )}
        <Stepper value={i.qty} onChange={onQty} label={i.name} />
      </div>
      <MatchSwitch item={i} />
    </li>
  )
}

/** Says what was removed and brings it back. Takes the focus, since the button that was pressed is gone. */
function Undo({ what, onUndo }: { what: string | null; onUndo: () => void }) {
  return (
    <div className="flex min-h-14 items-center gap-3 bg-sea-wash px-4 py-1.5">
      <p role="status" className="min-w-0 flex-1 break-words leading-snug">
        {what ? `Uklonjeno: ${what}` : 'Popis je ispražnjen.'}
      </p>
      <button type="button" autoFocus onClick={onUndo} aria-label={what ? `Vrati na popis: ${what}` : 'Vrati sve na popis'} className="min-h-11 shrink-0 px-2 font-semibold text-sea underline underline-offset-4">
        Vrati
      </button>
    </div>
  )
}

function ClearButton({ onClear }: { onClear: () => void }) {
  const [ask, setAsk] = useState(false)
  if (!ask)
    return (
      <button type="button" onClick={() => setAsk(true)} className="min-h-11 px-2 font-semibold text-ink-soft underline underline-offset-4">
        Isprazni
      </button>
    )
  return (
    <span className="flex items-center gap-2" role="group" aria-label="Isprazniti košaricu?">
      <button type="button" onClick={() => (onClear(), setAsk(false))} className="min-h-11 rounded-lg bg-miss px-3 font-semibold text-white">
        Da, isprazni
      </button>
      <button type="button" onClick={() => setAsk(false)} className="min-h-11 px-2 font-semibold text-sea" autoFocus>
        Odustani
      </button>
    </span>
  )
}

/** items = only products; freeCount = how many lines without a price stay out of the total. */
function Comparison({ items, freeCount }: { items: ListItem[]; freeCount: number }) {
  const { api } = useApp()
  const near = useNear()
  // Recalculate shortly after the list stops changing.
  const signature = items.map((i) => `${i.key}:${i.qty}:${i.match}`).join('|')
  const [debounced, setDebounced] = useState(signature)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(signature), 350)
    return () => clearTimeout(t)
  }, [signature])

  const asked = items.map((i) => ({ key: i.key, qty: i.qty, match: i.match }))
  const state = useAsync(
    near && debounced
      ? (s) => api.basket({ items: asked, lat: near.lat, lon: near.lon, radius_km: near.radius_km, chains: near.chains?.join(','), stores: near.stores?.join(','), max_stores: 200 }, s)
      : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [debounced, near?.id],
  )
  const names = useMemo(() => new Map(items.map((i) => [i.key, i.name])), [items])
  // Long lists are hard to scan and very long to listen to: show the first few, the rest on request.
  const [allComplete, setAllComplete] = useState(false)
  const [allIncomplete, setAllIncomplete] = useState(false)

  if (state.status === 'error') return <ErrorNote message={state.message} />
  if (state.status !== 'done') return <Spinner label="Uspoređujem trgovine…" />

  const { complete, incomplete, cheapestComplete, spread } = summarize(state.value.stores)

  const country = near && <CountryBasket request={{ items: asked, lat: near.lat, lon: near.lon, radius_km: 30 }} here={cheapestComplete?.total ?? null} />
  if (state.value.stores.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <p className="band">
          {near?.stores ? 'Trgovine koje ste odabrali nemaju ove proizvode. Odaberite druge ili povećajte' : `U krugu od ${near?.radius_km} km nema trgovine s ovim proizvodima. Povećajte`} udaljenost pritiskom na lokaciju na vrhu ekrana.
        </p>
        {country}
      </div>
    )
  }

  // Shops of one chain with the same total and the same products say the same thing: one row.
  const same = (b: StoreBasket) =>
    [b.total, ...b.lines.map((l) => `${l.used?.key ?? l.key}:${l.effective_price}`), ...b.missing.map((m) => m.key)].join('|')
  const completeGroups = groupStores(complete, same)
  const incompleteGroups = groupStores(
    incomplete.filter((b) => b.lines.length > 0), // a shop with nothing from the list is no help
    same,
  )

  return (
    <div className="flex flex-col gap-6" aria-live="polite" aria-busy={false}>
      {cheapestComplete ? (
        <section aria-labelledby="win-h" className="-mx-4 bg-card">
          <div className="px-4 pb-3 pt-4">
            <h2 id="win-h" className="text-ink-soft">
              Cijela košarica je najjeftinija u
            </h2>
            <p className="h-page mt-1">
              <ChainName code={cheapestComplete.store.chain} name={cheapestComplete.store.chain_name} className="!font-extrabold" />
            </p>
            <p className="mt-1.5 leading-snug">
              {cheapestComplete.store.address}
              <span className="block text-sm text-ink-soft">
                {distanceFromYou(cheapestComplete.store.distance_km, cheapestComplete.store.location_precision)}.{' '}
                <PublishedOn start date={cheapestComplete.store.price_date} />
              </span>
              <OpenHours hours={cheapestComplete.store.hours} week />
              {cheapestComplete.store.hours && <HoursCredit />}
              <a href={directionsUrl(cheapestComplete.store)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
                Upute do trgovine<span className="sr-only"> (otvara Google karte)</span>
              </a>
            </p>
          </div>
          <div aria-hidden="true" className="rail" />
          <div className="flex items-start gap-4 px-4 pb-4">
            <ShelfTag key={signature} amount={cheapestComplete.total} size="lg" className="tag-drop -mt-2" />
            <p className="flex-1 pt-3 leading-snug">
              {spread > 0 ? (
                <>
                  <strong>{formatEur(spread)} manje</strong> nego u najskupljoj trgovini koja također ima sve.
                </>
              ) : complete.length === 1 ? (
                'Jedina trgovina u blizini koja ima sve.'
              ) : (
                'Ista cijena kao u ostalim trgovinama koje imaju sve.'
              )}
            </p>
          </div>
          {freeCount > 0 && (
            <p className="px-4 pb-4 text-sm text-ink-soft">
              Zbroj je bez {freeCount} {plural(freeCount, 'dopisane stavke', 'dopisane stavke', 'dopisanih stavki')}, jer za njih nemamo cijene.
            </p>
          )}
          <div className="px-4 pb-4 empty:hidden">
            <Substitutes b={cheapestComplete} names={names} />
          </div>
        </section>
      ) : (
        <section className="band border-l-4 !border-l-miss">
          <h2 className="h-part text-miss">Nijedna trgovina u blizini nema sve</h2>
          <p className="mt-1.5">Ne uspoređujemo nejednake košarice. Povećajte udaljenost ili maknite proizvod koji nedostaje.</p>
        </section>
      )}

      <SplitCard baskets={state.value.stores} names={names} />

      {completeGroups.length > 1 && cheapestComplete && (
        <section aria-labelledby="complete-h">
          <h2 id="complete-h" className="h-part mb-2">
            Trgovine sa svim proizvodima
          </h2>
          <ol className="band-list divide-y divide-line">
            {(allComplete ? completeGroups : completeGroups.slice(0, COMPLETE_SHOWN)).map(({ first: b, others }) => (
              <li key={b.store.id} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  <GroupedStores first={b.store} others={others.map((o) => o.store)} />
                  <div className="flex flex-col items-end text-right">
                    {b.total === cheapestComplete.total ? <ShelfTag amount={b.total} size="sm" /> : <PriceFigure amount={b.total} />}
                    {b.total > cheapestComplete.total && <p className="num mt-0.5 text-sm text-ink-soft">+{formatEur(b.total - cheapestComplete.total)}</p>}
                  </div>
                </div>
                {b.store.id !== cheapestComplete.store.id && <Substitutes b={b} names={names} />}
              </li>
            ))}
          </ol>
          {!allComplete && completeGroups.length > COMPLETE_SHOWN && <ShowAll onClick={() => setAllComplete(true)} rest={completeGroups.length - COMPLETE_SHOWN} />}
        </section>
      )}

      {incompleteGroups.length > 0 && (
        <section aria-labelledby="incomplete-h">
          <h2 id="incomplete-h" className="h-part">
            Trgovine kojima nešto nedostaje
          </h2>
          <p className="mb-2 mt-1 text-sm text-ink-soft">Njihov zbroj vrijedi samo za dio košarice, pa ih ne uspoređujemo s ostalima.</p>
          <ul className="band-list divide-y divide-line">
            {(allIncomplete ? incompleteGroups : incompleteGroups.slice(0, INCOMPLETE_SHOWN)).map(({ first: b, others }) => (
              <li key={b.store.id} className="border-l-4 border-l-miss py-3 pl-3 pr-4">
                <div className="flex items-start gap-3">
                  <GroupedStores first={b.store} others={others.map((o) => o.store)} />
                  <div className="flex flex-col items-end text-right text-ink-soft">
                    <PriceFigure amount={b.total} className="text-[1.6rem]" />
                    <p className="text-sm">
                      za {b.lines.length} od {b.lines.length + b.missing.length}
                    </p>
                  </div>
                </div>
                <p className="mt-1 text-miss">
                  <strong>
                    Nedostaje {b.missing.length} {plural(b.missing.length, 'proizvod', 'proizvoda', 'proizvoda')}:
                  </strong>{' '}
                  {b.missing.map((m) => names.get(m.key) ?? m.name ?? 'nepoznat proizvod').join(', ')}
                </p>
                <Substitutes b={b} names={names} />
              </li>
            ))}
          </ul>
          {!allIncomplete && incompleteGroups.length > INCOMPLETE_SHOWN && (
            <ShowAll onClick={() => setAllIncomplete(true)} rest={incompleteGroups.length - INCOMPLETE_SHOWN} />
          )}
        </section>
      )}

      {country}
    </div>
  )
}

const COMPLETE_SHOWN = 8
const INCOMPLETE_SHOWN = 4

function ShowAll({ rest, onClick }: { rest: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-3 min-h-12 w-full rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
      Prikaži još {rest}
    </button>
  )
}

/** Per store: which products were used instead of the one on the list ("zamjena"). */
function Substitutes({ b, names }: { b: StoreBasket; names: Map<string, string> }) {
  const subs = b.lines.filter((l) => l.used?.substitute)
  const [open, setOpen] = useState(subs.length <= 3)
  if (!subs.length) return null
  return (
    <div className="mt-2 border-l-2 border-line pl-3 text-sm">
      {open ? (
        <>
          <p className="font-semibold">{subs.length === 1 ? 'Zamjena sličnim proizvodom' : 'Zamjene sličnim proizvodima'}</p>
          <ul>
            {subs.map((l) => (
              <li key={l.key} className="mt-1 leading-snug">
                {l.used!.name}
                {sizeNote(l.used!.name, formatSize(l.used!.quantity, l.used!.unit))}, <span className="num whitespace-nowrap">{l.qty} × {formatEur(l.effective_price)}</span>
                <span className="block text-ink-soft">umjesto: {names.get(l.key) ?? l.key}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 font-semibold text-sea underline underline-offset-4">
          Pokaži {subs.length} {plural(subs.length, 'zamjenu', 'zamjene', 'zamjena')} sličnim proizvodom
        </button>
      )}
    </div>
  )
}
