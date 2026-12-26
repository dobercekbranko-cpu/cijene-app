import { useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams, Link } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { plural } from '../lib/format'
import { ErrorNote, PageTitle, Spinner } from '../components/bits'
import { ProductRow } from '../components/ProductRow'
import { useAddToBasket } from '../components/AddToBasket'
import type { CategoryProductsResponse, CategorySort, ProductAtBest } from '../api'

const SORTS: { value: CategorySort; label: string }[] = [
  { value: 'popular', label: 'Najraširenije prvo' },
  { value: 'price', label: 'Najniža cijena prvo' },
  { value: 'unit', label: 'Najpovoljnije po kg ili litri' },
  { value: 'discount', label: 'Samo akcije, najveći popust prvo' },
]

/** One kind of product: everything nearby shops have of it. */
export default function CategoryPage() {
  const { code = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const sort = SORTS.find((s) => s.value === params.get('red'))?.value ?? 'popular'
  const { api } = useApp()
  const near = useNear()
  const [tries, setTries] = useState(0)
  const names = useAsync((s) => api.categories(s), [tries])
  const name = names.status === 'done' ? names.value.departments.flatMap((d) => d.categories).find((c) => c.code === code)?.name : undefined
  const first = useAsync(near ? (s) => api.categoryProducts(code, { ...near, sort }, s).then((r) => ({ ...r, of: [code, sort, near.id].join() })) : null, [code, sort, near?.id, tries])
  // While another order loads, the old rows stay, paler, and cannot be continued.
  const old = first.status === 'done' && first.value.of !== [code, sort, near?.id].join()
  const add = useAddToBasket()

  // Later pages, added under the first.
  const [more, setMore] = useState<{ products: ProductAtBest[]; next: number | null }>({ products: [], next: null })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const now = useRef('')
  now.current = [code, sort, near?.id].join()
  useEffect(() => {
    if (first.status === 'done') setMore({ products: [], next: first.value.next })
    setError(null)
  }, [first])
  useEffect(() => {
    if (name) document.title = `${name}, Cijene`
  }, [name])

  async function loadMore() {
    if (!near || more.next == null) return
    const asked = now.current
    setBusy(true)
    setError(null)
    try {
      const r: CategoryProductsResponse = await api.categoryProducts(code, { ...near, sort, offset: more.next })
      // The order was changed in the meantime: these rows belong to the old one.
      if (now.current === asked) setMore((m) => ({ products: [...m.products, ...r.products], next: r.next }))
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }

  const list = first.status === 'done' ? [...first.value.products, ...more.products] : []
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link to="/" className="-ml-1 flex min-h-11 items-center gap-1 self-start font-semibold text-sea">
          <span aria-hidden="true">‹</span> Svi odjeli
        </Link>
        <PageTitle>{name ?? 'Odjel'}</PageTitle>
      </div>
      <label className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
        Poredaj
        <select value={sort} onChange={(e) => setParams({ red: e.target.value }, { replace: true })} className="min-h-12 grow rounded-lg border-2 border-ink bg-card px-3 font-normal">
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      {first.status === 'error' && <ErrorNote message={first.message} onRetry={() => setTries((n) => n + 1)} />}
      {(first.status === 'loading' || first.status === 'idle') && <Spinner label="Učitavam proizvode…" />}
      {first.status === 'done' && (
        <section aria-labelledby="cat-res-h" aria-busy={old} className={old ? 'opacity-60' : ''}>
          <h2 id="cat-res-h" className="h-part mb-2" aria-live="polite">
            {first.value.total === 0 ? (sort === 'discount' && !old ? 'Trenutno nema akcija' : 'Nema proizvoda u blizini') : `${first.value.total} ${plural(first.value.total, 'proizvod', 'proizvoda', 'proizvoda')} u blizini`}
          </h2>
          {first.value.total === 0 && !old && (
            <>
              <p className="text-ink-soft">Povećajte udaljenost pritiskom na lokaciju na vrhu ekrana{sort === 'discount' && ' ili pogledajte sve proizvode'}.</p>
              {sort === 'discount' && (
                <button type="button" onClick={() => setParams({}, { replace: true })} className="mt-3 min-h-12 w-full rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
                  Prikaži sve proizvode
                </button>
              )}
            </>
          )}
          {list.length > 0 && (
            <ul className="band-list">
              {list.map((p) => (
                <ProductRow key={p.key} p={p} onAdd={add.request} />
              ))}
            </ul>
          )}
          {more.next != null && !old && (
            <button type="button" onClick={loadMore} disabled={busy} className="mt-3 min-h-12 w-full rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash disabled:opacity-60">
              {busy ? 'Učitavam…' : 'Prikaži još'}
            </button>
          )}
          {error && <ErrorNote message={error} onRetry={loadMore} />}
          {add.message && (
            <p role="alert" className="mt-2 text-miss">
              {add.message}
            </p>
          )}
          {add.dialog}
        </section>
      )}
    </div>
  )
}
