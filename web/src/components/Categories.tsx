import { Link } from 'react-router'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'

/** Every department of the shop, each opening to its kinds of products. */
export function Categories({ tries = 0 }: { tries?: number }) {
  const { api } = useApp()
  const state = useAsync((s) => api.categories(s), [tries])
  if (state.status === 'error' || (state.status === 'done' && !state.value.departments.length)) return null
  return (
    <section aria-labelledby="cat-h">
      <h2 id="cat-h" className="h-part mb-2">
        Odjeli
      </h2>
      <div className="band-list divide-y divide-line">
        {/* Empty rows of the same height, so nothing below jumps when the names arrive. */}
        {state.status !== 'done' && Array.from({ length: 10 }, (_, i) => <div key={i} aria-hidden="true" className="min-h-13" />)}
        {state.status === 'done' && state.value.departments.map((d) => (
          <details key={d.name} className="group">
            <summary className="flex min-h-13 cursor-pointer list-none items-center justify-between gap-3 px-4 text-lg font-semibold hover:bg-sea-wash [&::-webkit-details-marker]:hidden">
              {d.name}
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-sea transition-transform group-open:rotate-180">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </summary>
            <ul className="border-t border-line bg-paper px-4 py-1">
              {d.categories.map((c) => (
                <li key={c.code}>
                  <Link to={`/odjel/${c.code}`} className="flex min-h-12 items-center font-semibold text-sea underline underline-offset-4">
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  )
}
