import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useApp, useNear } from '../state/AppState'
import { useAsync } from '../lib/useAsync'
import { alertsAllowed, alertWay, listenForAlertTap, planOf, saveAlerts, stopAlerts, turnOnAlerts, type AlertState } from '../lib/alerts'
import { formatEur } from '../lib/format'
import { byAsked, priceNews } from '../lib/priceNews'

/** What the device's own check should ask, whenever the followed products or the place change. */
function usePlan() {
  const { api, data } = useApp()
  const near = useNear()
  const s = data?.settings
  if (!s || !near) return null
  return planOf(s, near.id, api.productsUrl((s.followed ?? []).map((f) => f.key), near))
}

/** Keeps the check in the background up to date with the app, and opens the page a notification names. */
export function AlertSync() {
  const { data } = useApp()
  const go = useNavigate()
  const plan = usePlan()
  const on = data?.settings.alerts ?? false
  const was = useRef(false)
  const text = plan && JSON.stringify(plan)
  useEffect(() => {
    if (!text) return
    if (on) void saveAlerts(JSON.parse(text)).catch(() => {})
    else if (was.current) void stopAlerts().catch(() => {})
    was.current = on
  }, [on, text])
  useEffect(() => {
    void listenForAlertTap((route) => void go(route)).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}

/** On the first screen: followed products that got cheaper since the person last saw their prices. */
export function Cheaper() {
  const { api, data, sawPrices } = useApp()
  const near = useNear()
  const s = data?.settings
  const followed = s?.followed ?? []
  const keys = followed.map((f) => f.key).join(',')
  const state = useAsync(near && keys ? (signal) => api.products(keys.split(','), near, signal) : null, [keys, near?.id])
  const products = state.status === 'done' ? state.value.products : null
  // Somewhere else the prices are other prices, not news.
  const elsewhere = s?.seenFor !== near?.id
  useEffect(() => {
    if (products && near && elsewhere) sawPrices(products, near.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, elsewhere])
  if (!products || elsewhere) return null
  const news = priceNews(followed, byAsked(products))
  if (!news.length) return null
  return (
    <section aria-labelledby="news-h" className="band">
      <h2 id="news-h" className="h-part">
        Pojeftinilo je što pratite
      </h2>
      <ul className="mt-2 flex flex-col gap-1.5">
        {news.slice(0, 3).map((n) => (
          <li key={n.key} className="leading-snug">
            <Link to={`/proizvod/${encodeURIComponent(n.key)}`} className="font-semibold underline-offset-4 hover:underline">
              {n.name}
            </Link>
            <span className="block text-sm text-ink-soft">
              <span className="num font-bold text-ok">{formatEur(n.price)}</span>, prije <span className="num">{formatEur(n.was)}</span>
              {n.shop && <> ({n.shop})</>}
            </span>
          </li>
        ))}
      </ul>
      <Link to="/pracenje" className="mt-1 inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
        {news.length > 3 ? `Svi praćeni proizvodi, još ${news.length - 3} pojeftinilo` : 'Svi praćeni proizvodi'}
      </Link>
    </section>
  )
}

const PROBLEM: Record<Exclude<AlertState, 'on'>, string> = {
  denied: 'Obavijesti su isključene za ovu aplikaciju. Dopustite ih u postavkama uređaja pa pokušajte ponovno.',
  install: 'Preglednik to dopušta tek kad je aplikacija na početnom zaslonu. Dodajte je na stranici „Moje”, otvorite s početnog zaslona i pokušajte ponovno.',
  failed: 'Na ovom uređaju obavijesti nije moguće uključiti. Pojeftinjenja ćete vidjeti na prvom zaslonu kad otvorite aplikaciju.',
}

/** Turns the device's own check on and off. */
export function AlertSwitch() {
  const { data, setSettings } = useApp()
  const plan = usePlan()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const on = data?.settings.alerts ?? false
  const way = alertWay()
  useEffect(() => {
    if (on) alertsAllowed().then((ok) => setProblem(ok ? null : PROBLEM.denied)).catch(() => {})
  }, [on])
  if (way === 'none')
    return <p className="text-sm text-ink-soft">Kad nešto pojeftini, vidjet ćete na prvom zaslonu čim otvorite aplikaciju. Aplikacija za Android može i sama javiti.</p>

  async function press() {
    setProblem(null)
    if (on) return setSettings({ alerts: false })
    if (!plan) return
    setBusy(true)
    const state = await turnOnAlerts(plan)
    setBusy(false)
    if (state === 'on') setSettings({ alerts: true })
    else setProblem(PROBLEM[state])
  }
  return (
    <section aria-labelledby="alert-h" className="band">
      <h2 id="alert-h" className="h-part">
        Javi mi kad pojeftini
      </h2>
      <p className="mt-1 text-ink-soft">
        {on
          ? 'Uključeno. Uređaj nekoliko puta dnevno, samo danju, sam provjeri cijene i javi se kad nešto pojeftini.'
          : 'Uređaj nekoliko puta dnevno sam provjeri cijene i pošalje obavijest. Bez prijave, popis ostaje na ovom uređaju.'}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={press}
        className={`mt-3 min-h-12 w-full rounded-lg border-2 border-sea px-4 font-bold ${on ? 'text-sea hover:bg-sea-wash' : 'bg-sea text-white hover:bg-sea-dark'}`}
      >
        {on ? 'Isključi obavijesti' : 'Uključi obavijesti'}
      </button>
      <p role="status" className={problem ? 'mt-2 font-semibold' : ''}>
        {problem}
      </p>
    </section>
  )
}
