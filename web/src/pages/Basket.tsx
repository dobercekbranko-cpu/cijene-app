import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { summarize, itemCount, type ListItem } from '../lib/basket'
import { distanceFromYou, formatDistance, formatEur, formatSize, plural } from '../lib/format'
import { MatchSwitch } from '../components/MatchSwitch'
import { SplitCard } from '../components/SplitCard'
import { ShareButton } from '../components/ShareButton'
import { ApproxBadge, ChainName, ErrorNote, PageTitle, Price, PublishedOn, ShelfTag, Spinner, Stepper } from '../components/bits'
import type { StoreBasket } from '../api'

export default function BasketPage() {
  const { data, setItemQty, clearList } = useApp()
  const items = data?.list.items ?? []

  return (
    <div className="flex flex-col gap-5">
      <div>
        <PageTitle>Košarica</PageTitle>
        <p className="mt-1 text-sm text-ink-soft">
          Spremljeno samo na ovom uređaju.{' '}
          <Link to="/ja" className="font-semibold text-sea underline underline-offset-4">
            Zašto?
          </Link>
        </p>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-line p-6 text-center">
          <p className="font-display text-xl font-bold">Košarica je prazna</p>
          <p className="mt-1 text-ink-soft">Dodajte proizvode koje kupujete, a mi ćemo izračunati gdje je cijela košarica najjeftinija.</p>
          <Link to="/" className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-sea px-5 font-semibold text-white hover:bg-sea-dark">
            Potraži proizvode
          </Link>
        </div>
      ) : (
        <>
          <section aria-labelledby="items-h">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 id="items-h" className="font-display text-xl font-bold">
                {items.length} {plural(items.length, 'proizvod', 'proizvoda', 'proizvoda')}, {itemCount(items)} kom.
              </h2>
              <ClearButton onClear={clearList} />
            </div>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
              {items.map((i) => (
                <li key={i.key} className="px-4 py-2.5">
                  <div className="flex items-center gap-3">
                    <Link to={`/proizvod/${encodeURIComponent(i.key)}`} className="min-w-0 flex-1 py-1 font-medium leading-snug hover:text-sea">
                      {i.name}
                      {i.match === 'similar' && <span className="block text-sm font-normal text-sea">ili sličan</span>}
                    </Link>
                    <Stepper value={i.qty} onChange={(n) => setItemQty(i.key, n)} label={i.name} />
                  </div>
                  <MatchSwitch item={i} />
                </li>
              ))}
            </ul>
          </section>
          <ShareButton items={items} />
          <Comparison items={items} />
        </>
      )}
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

function Comparison({ items }: { items: ListItem[] }) {
  const { api } = useApp()
  const near = useNear()
  // Recalculate shortly after the list stops changing.
  const signature = items.map((i) => `${i.key}:${i.qty}:${i.match}`).join('|')
  const [debounced, setDebounced] = useState(signature)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(signature), 350)
    return () => clearTimeout(t)
  }, [signature])

  const state = useAsync(
    near && debounced
      ? (s) =>
          api.basket(
            { items: items.map((i) => ({ key: i.key, qty: i.qty, match: i.match })), lat: near.lat, lon: near.lon, radius_km: near.radius_km, max_stores: 60 },
            s,
          )
      : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [debounced, near?.lat, near?.lon, near?.radius_km],
  )
  const names = useMemo(() => new Map(items.map((i) => [i.key, i.name])), [items])
  // Long lists are hard to scan and very long to listen to: show the first few, the rest on request.
  const [allComplete, setAllComplete] = useState(false)
  const [allIncomplete, setAllIncomplete] = useState(false)

  if (state.status === 'error') return <ErrorNote message={state.message} />
  if (state.status !== 'done') return <Spinner label="Uspoređujem trgovine…" />

  const { complete, incomplete, cheapestComplete, spread } = summarize(state.value.stores)

  if (state.value.stores.length === 0) {
    return (
      <p className="rounded-2xl border border-line bg-card p-5">
        U krugu od {near?.radius_km} km nema trgovine s ovim proizvodima. Povećajte udaljenost pritiskom na lokaciju na vrhu ekrana.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-5" aria-live="polite" aria-busy={false}>
      {cheapestComplete ? (
        <section aria-labelledby="win-h" className="rounded-2xl bg-ink p-5 text-white">
          <h2 id="win-h" className="text-white/80">
            Cijela košarica je najjeftinija u
          </h2>
          <p className="mt-1 text-xl">
            <ChainName code={cheapestComplete.store.chain} name={cheapestComplete.store.chain_name} className="text-white" />, {cheapestComplete.store.address}
          </p>
          <div className="mt-3 flex items-end gap-3">
            <ShelfTag key={signature} amount={cheapestComplete.total} size="lg" className="tag-drop" />
          </div>
          <p className="mt-3 text-white/85">
            {spread > 0 ? (
              <>
                To je <strong className="text-tag">{formatEur(spread)} manje</strong> nego u najskupljoj trgovini koja također ima sve.
              </>
            ) : complete.length === 1 ? (
              'Jedina trgovina u blizini koja ima sve.'
            ) : (
              'Ista cijena kao u ostalim trgovinama koje imaju sve.'
            )}
          </p>
          <p className="mt-1 text-sm text-white/75">
            {distanceFromYou(cheapestComplete.store.distance_km, cheapestComplete.store.location_precision)}. <PublishedOn start date={cheapestComplete.store.price_date} className="!text-white/75" />
          </p>
          <Substitutes b={cheapestComplete} names={names} tone="dark" />
        </section>
      ) : (
        <section className="rounded-2xl border-2 border-miss bg-miss-wash p-5">
          <h2 className="font-display text-xl font-bold text-miss">Nijedna trgovina u blizini nema sve</h2>
          <p className="mt-1">Ne uspoređujemo nejednake košarice. Povećajte udaljenost ili maknite proizvod koji nedostaje.</p>
        </section>
      )}

      <SplitCard baskets={state.value.stores} names={names} />

      {complete.length > 0 && (
        <section aria-labelledby="complete-h">
          <h2 id="complete-h" className="mb-2 font-display text-xl font-bold">
            Trgovine sa svim proizvodima
          </h2>
          <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
            {(allComplete ? complete : complete.slice(0, COMPLETE_SHOWN)).map((b, i) => (
              <li key={b.store.id} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="num w-6 shrink-0 pt-0.5 font-display text-lg font-bold text-ink-soft">
                    {i + 1}.
                  </span>
                  <StoreCell b={b} />
                  <div className="text-right">
                    {i === 0 ? <ShelfTag amount={b.total} size="sm" /> : <Price amount={b.total} className="text-xl" />}
                    {i > 0 && cheapestComplete && (
                      <p className="num text-sm text-ink-soft">+{formatEur(b.total - cheapestComplete.total)}</p>
                    )}
                  </div>
                </div>
                <Substitutes b={b} names={names} />
              </li>
            ))}
          </ol>
          {!allComplete && complete.length > COMPLETE_SHOWN && (
            <ShowAll count={complete.length} onClick={() => setAllComplete(true)} />
          )}
        </section>
      )}

      {incomplete.length > 0 && (
        <section aria-labelledby="incomplete-h">
          <h2 id="incomplete-h" className="font-display text-xl font-bold">
            Trgovine kojima nešto nedostaje
          </h2>
          <p className="mb-2 text-sm text-ink-soft">Nisu rangirane uz ostale: njihov zbroj vrijedi samo za dio košarice.</p>
          <ul className="flex flex-col gap-2">
            {(allIncomplete ? incomplete : incomplete.slice(0, INCOMPLETE_SHOWN)).map((b) => (
              <li key={b.store.id} className="rounded-2xl border border-line border-l-4 border-l-miss bg-card px-4 py-3">
                <div className="flex items-start gap-3">
                  <StoreCell b={b} />
                  <div className="text-right">
                    <Price amount={b.total} className="text-lg text-ink-soft" />
                    <p className="text-sm text-ink-soft">
                      za {b.lines.length} od {b.lines.length + b.missing.length} proizvoda
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-miss">
                  <strong>
                    Nedostaje {b.missing.length} {plural(b.missing.length, 'proizvod', 'proizvoda', 'proizvoda')}:
                  </strong>{' '}
                  {b.missing.map((m) => names.get(m.key) ?? m.name ?? 'nepoznat proizvod').join(', ')}
                </p>
                <Substitutes b={b} names={names} />
              </li>
            ))}
          </ul>
          {!allIncomplete && incomplete.length > INCOMPLETE_SHOWN && (
            <ShowAll count={incomplete.length} onClick={() => setAllIncomplete(true)} />
          )}
        </section>
      )}
    </div>
  )
}

const COMPLETE_SHOWN = 10
const INCOMPLETE_SHOWN = 5

function ShowAll({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-2 w-full rounded-2xl border border-line bg-card px-4 py-3 font-semibold text-sea">
      Prikaži sve ({count} {plural(count, 'trgovina', 'trgovine', 'trgovina')})
    </button>
  )
}

function StoreCell({ b }: { b: StoreBasket }) {
  return (
    <div className="min-w-0 flex-1">
      <ChainName code={b.store.chain} name={b.store.chain_name} />
      <p className="text-ink-soft">{b.store.address}</p>
      <p className="text-sm text-ink-soft">
        {formatDistance(b.store.distance_km, b.store.location_precision)}
        {b.store.location_precision === 'town' && <ApproxBadge />}
        {', '}
        <PublishedOn date={b.store.price_date} />
      </p>
    </div>
  )
}

/** Per store: which products were used instead of the one on the list ("zamjena"). */
function Substitutes({ b, names, tone = 'light' }: { b: StoreBasket; names: Map<string, string>; tone?: 'light' | 'dark' }) {
  const subs = b.lines.filter((l) => l.used?.substitute)
  if (!subs.length) return null
  const dark = tone === 'dark'
  return (
    <div className={`mt-3 rounded-lg ${dark ? 'bg-white/10' : 'bg-paper'} px-3 py-2`}>
      <p className={`text-sm font-semibold ${dark ? 'text-white/85' : 'text-ink-soft'}`}>
        {subs.length === 1 ? 'Jedan proizvod je zamijenjen sličnim:' : `${subs.length} proizvoda su zamijenjena sličnima:`}
      </p>
      <ul className="mt-1 flex flex-col gap-1.5">
        {subs.map((l) => (
          <li key={l.key} className="text-sm">
            <span className="mr-1.5 inline-block rounded bg-tag px-1.5 text-xs font-bold text-ink">zamjena</span>
            <strong className="font-semibold">{l.used!.name}</strong>
            {sizeNote(l.used!.name, formatSize(l.used!.quantity, l.used!.unit))}
            {', '}
            <span className="num">{l.qty} × {formatEur(l.effective_price)}</span>
            <span className={`block text-xs ${dark ? 'text-white/70' : 'text-ink-soft'}`}>umjesto: {names.get(l.key) ?? l.key}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** " (650 g)" unless the name already says the pack size. */
function sizeNote(name: string, size: string | null): string {
  if (!size) return ''
  const squash = (t: string) => t.toLowerCase().replace(/\s+/g, '')
  return squash(name).includes(squash(size)) ? '' : ` (${size})`
}
