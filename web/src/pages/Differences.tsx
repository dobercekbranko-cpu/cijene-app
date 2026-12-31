import { useState } from 'react'
import { Link } from 'react-router'
import { useApp } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { formatEur, formatPercent, formatSize, plural, sizeNote } from '../lib/format'
import type { ChainDifference } from '../api'
import { ErrorNote, PageTitle, PublishedOn, Spinner } from '../components/bits'

/** How much one chain's regular prices differ between its own shops. */
export default function DifferencesPage() {
  const { api, data } = useApp()
  const [chosen, setChosen] = useState('')
  const [tries, setTries] = useState(0)
  const chains = useAsync((s) => api.chainDifferences(null, s), [tries])
  const all = chains.status === 'done' ? chains.value.chains : []
  const mine = data?.settings.myChains ?? []
  // To start with: a chain the person picked, or the one whose prices differ the most.
  const first = all.find((c) => mine.includes(c.chain)) ?? [...all].sort((a, b) => b.differ / b.products - a.differ / a.products)[0]
  const code = chosen || first?.chain || ''
  const chain = all.find((c) => c.chain === code)
  const state = useAsync(code ? (s) => api.chainDifferences(code, s).then((r) => ({ of: code, rows: r.products })) : null, [code, tries])
  const rows = state.status === 'done' && state.value.of === code ? state.value.rows : null
  const share = chain ? (chain.differ / Math.max(1, chain.products)) * 100 : 0
  const retry = () => setTries((n) => n + 1)
  return (
    <div className="flex flex-col gap-5">
      <div>
        <PageTitle>Razlike unutar lanca</PageTitle>
        <p className="mt-2 text-ink-soft">Isti lanac, isti proizvod, druga trgovina: koliko se razlikuju redovne cijene.</p>
      </div>
      {chains.status === 'error' && <ErrorNote message={chains.message} onRetry={retry} />}
      {chains.status === 'loading' && <Spinner label="Učitavam lance…" />}
      {chains.status === 'done' && !all.length && <p>Još nemamo podatke za usporedbu.</p>}
      {chain && (
        <>
          <label className="font-semibold">
            Lanac
            <select value={code} onChange={(e) => setChosen(e.target.value)} className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-2 font-normal">
              {all.map((c) => (
                <option key={c.chain} value={c.chain}>
                  {c.chain_name}
                </option>
              ))}
            </select>
          </label>
          <p className="band">
            <strong className="num text-2xl">{formatPercent(share)}</strong> proizvoda nema istu cijenu u svim trgovinama: {chain.differ.toLocaleString('hr')} od {chain.products.toLocaleString('hr')}, u {chain.shops.toLocaleString('hr')}{' '}
            {plural(chain.shops, 'trgovini', 'trgovine', 'trgovina')}.
            {chain.day && (
              <span className="mt-1 block text-sm text-ink-soft">
                <PublishedOn start date={chain.day} />
              </span>
            )}
          </p>
          {state.status === 'error' && <ErrorNote message={state.message} onRetry={retry} />}
          {!rows && state.status !== 'error' && <Spinner label="Učitavam proizvode…" />}
          {rows && rows.length > 0 && (
            <section aria-labelledby="dif-h">
              <h2 id="dif-h" className="h-part mb-2">
                Najveće razlike
              </h2>
              <ul className="band-list divide-y divide-line">
                {rows.map((p) => (
                  <Row key={p.key} p={p} />
                ))}
              </ul>
            </section>
          )}
          {rows && !rows.length && <p>U ovom lancu nismo našli proizvode s različitim cijenama.</p>}
        </>
      )}
    </div>
  )
}

function Row({ p }: { p: ChainDifference }) {
  const where = (e: ChainDifference['low']) => `${[e.address, e.city].filter(Boolean).join(', ')}${e.shops > 1 ? ` i još ${e.shops - 1}` : ''}`
  return (
    <li className="px-4 py-3">
      <Link to={`/proizvod/${encodeURIComponent(p.key)}`} className="block font-semibold leading-snug hover:text-sea">
        {p.name}
        <span className="font-normal text-ink-soft">{sizeNote(p.name, formatSize(p.quantity, p.unit))}</span>
      </Link>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3">
        <dt className="num font-bold text-ok">{formatEur(p.low.price)}</dt>
        <dd className="text-sm leading-6 text-ink-soft">{where(p.low)}</dd>
        <dt className="num font-bold">{formatEur(p.high.price)}</dt>
        <dd className="text-sm leading-6 text-ink-soft">{where(p.high)}</dd>
      </dl>
    </li>
  )
}
