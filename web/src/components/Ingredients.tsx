import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import type { ListItem } from '../lib/basket'
import { plural, sizeNote, formatSize } from '../lib/format'
import { addChoices, findProducts, needs, type Choice, type Dish, type Need } from '../lib/plan'
import { itemOf, type ItemId } from '../lib/recipes'
import { ErrorNote } from './bits'

interface Added {
  bought: { need: Need; choice: Choice }[]
  missing: Need[]
  left: number
  before: ListItem[]
}

/**
 * What the dishes need, to tick and put on the shopping list. Salt, oil and the like start unticked.
 * Products are looked for only when the button is pressed.
 */
export function Ingredients({ dishes, action }: { dishes: Dish[]; action: string }) {
  const { api, data, replaceList } = useApp()
  const near = useNear()
  /** Ingredients whose tick the person changed. */
  const [flipped, setFlipped] = useState<ReadonlySet<ItemId>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState<Added | null>(null)
  const search = useRef<AbortController | null>(null)
  const result = useRef<HTMLHeadingElement>(null)
  const what = dishes.map((d) => d.recipe.id + d.portions).join()

  // Other dishes or another number of people: what was added before no longer describes this list.
  useEffect(() => {
    setAdded(null)
    setError(null)
    setBusy(false)
    return () => search.current?.abort()
  }, [what])
  useEffect(() => {
    if (added) result.current?.focus()
  }, [added])

  const list = needs(dishes)
  const ticked = (n: Need) => !itemOf(n.id).home !== flipped.has(n.id)
  const wanted = list.filter(ticked)
  const flip = (id: ItemId) =>
    setFlipped((old) => {
      const next = new Set(old)
      if (!next.delete(id)) next.add(id)
      return next
    })

  async function add() {
    if (!near || !data) return
    const ctrl = (search.current = new AbortController())
    setBusy(true)
    setError(null)
    try {
      const found = await findProducts(api, near, wanted, ctrl.signal)
      if (ctrl.signal.aborted) return
      const bought = found.flatMap(({ need, choice }) => (choice ? [{ need, choice }] : []))
      const before = data.list.items
      const { items, left } = addChoices(before, bought.map((b) => b.choice))
      if (bought.length) replaceList(items)
      setAdded({ bought, missing: found.filter((f) => !f.choice).map((f) => f.need), left, before })
    } catch (e) {
      if (!ctrl.signal.aborted) setError((e as Error)?.message || 'Nešto nije u redu. Pokušajte ponovno.')
    }
    if (!ctrl.signal.aborted) setBusy(false)
  }

  if (added)
    return (
      <Result
        added={added}
        headingRef={result}
        onUndo={() => {
          replaceList(added.before)
          setAdded(null)
        }}
      />
    )

  const group = (title: string, note: string | null, rows: Need[]) =>
    rows.length > 0 && (
      <fieldset className="min-w-0">
        <legend className="px-4 pt-4 font-semibold">{title}</legend>
        {note && <p className="px-4 text-sm text-ink-soft">{note}</p>}
        <ul className="mt-1 divide-y divide-line">
          {rows.map((n) => (
            <li key={n.id}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-1.5 hover:bg-sea-wash">
                <input type="checkbox" checked={ticked(n)} disabled={busy} onChange={() => flip(n.id)} className="size-6 shrink-0 accent-[var(--color-sea)]" />
                <span className="min-w-0 flex-1 font-medium">{itemOf(n.id).name}</span>
                <span className="num max-w-[50%] text-right text-ink-soft">{n.text}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
    )

  return (
    <div className="flex flex-col gap-3">
      <div className="band-list">
        {group('Za kupnju', 'Maknite kvačicu s onoga što već imate.', list.filter((n) => !itemOf(n.id).home))}
        {group('Možda već imate kod kuće', 'Označite samo ono što treba kupiti.', list.filter((n) => itemOf(n.id).home))}
      </div>
      {error && <ErrorNote message={error} />}
      <button
        type="button"
        onClick={add}
        disabled={busy || !wanted.length || !near}
        className="min-h-13 rounded-lg bg-sea px-5 text-lg font-bold text-white hover:bg-sea-dark disabled:opacity-60"
      >
        {busy ? 'Tražim proizvode u blizini…' : wanted.length ? `${action} (${wanted.length})` : 'Ništa nije označeno'}
      </button>
      <p className="text-sm text-ink-soft">
        Za svaki sastojak biramo povoljan proizvod uobičajene veličine iz trgovina u blizini. Ukupnu cijenu po trgovinama vidjet ćete u košarici.
      </p>
    </div>
  )
}

function Result({ added, headingRef, onUndo }: { added: Added; headingRef: React.Ref<HTMLHeadingElement>; onUndo: () => void }) {
  const { bought, missing, left } = added
  const n = bought.length - left
  return (
    <div className="flex flex-col gap-3">
      <h3 ref={headingRef} tabIndex={-1} className="h-part focus:outline-none">
        {n > 0 ? `Na popisu: ${n} ${plural(n, 'proizvod', 'proizvoda', 'proizvoda')}` : 'Ništa nije dodano'}
      </h3>
      {left > 0 && <p className="font-semibold text-miss">Popis prima najviše 50 proizvoda, pa ih {left} nije stalo.</p>}
      {bought.length > 0 && (
        <ul aria-label="Dodani proizvodi" className="band-list divide-y divide-line">
          {bought.map(({ need, choice: { product: p, qty, packs } }) => (
            <li key={need.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5">
              <span className="min-w-0">
                <span className="block text-sm text-ink-soft">
                  {itemOf(need.id).name}, {need.text}
                </span>
                <span className="font-medium">
                  {p.name}
                  <span className="font-normal text-ink-soft">{sizeNote(p.name, formatSize(p.quantity, p.unit))}</span>
                </span>
                {p.similar_group && <span className="block text-sm text-sea">ili sličan</span>}
              </span>
              <span className="num shrink-0">{packs ? `${qty} kom.` : `${qty} kg`}</span>
            </li>
          ))}
        </ul>
      )}
      {bought.some(({ need, choice }) => !choice.packs && need.amount < choice.qty * 750) && (
        <p className="text-sm text-ink-soft">Robu na vagu popis računa po cijelom kilogramu. Ako je uzmete manje, platit ćete manje.</p>
      )}
      {missing.length > 0 && (
        <div className="band">
          <p className="font-semibold">Za ovo nismo našli siguran izbor u blizini</p>
          <ul className="mt-1">
            {missing.map((m) => (
              <li key={m.id}>
                <Link to={`/?q=${encodeURIComponent(itemOf(m.id).q)}`} className="inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
                  Potraži: {itemOf(m.id).name}, {m.text}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2.5 [&>*]:grow">
        {n > 0 && (
          <Link to="/kosarica" className="flex min-h-13 items-center justify-center rounded-lg bg-sea px-5 text-lg font-bold text-white hover:bg-sea-dark">
            Otvori košaricu
          </Link>
        )}
        <button type="button" onClick={onUndo} className="min-h-13 rounded-lg border-2 border-sea px-5 font-semibold text-sea hover:bg-sea-wash">
          {n > 0 ? 'Poništi dodavanje' : 'Natrag na sastojke'}
        </button>
      </div>
    </div>
  )
}
