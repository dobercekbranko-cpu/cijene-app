import { useApp } from '../state/AppState'
import { PageTitle } from '../components/bits'

/** The chains' own pages with their leaflets. Links only: the leaflets belong to the chains. */
const PAGES: { code: string; name: string; url: string; leaflets?: true }[] = [
  { code: 'eurospin', name: 'Eurospin', url: 'https://www.eurospin.hr/' },
  { code: 'kaufland', name: 'Kaufland', url: 'https://www.kaufland.hr/aktualni-katalozi.html', leaflets: true },
  { code: 'konzum', name: 'Konzum', url: 'https://www.konzum.hr/' },
  { code: 'ktc', name: 'KTC', url: 'https://www.ktc.hr/aktualni-katalozi/13', leaflets: true },
  { code: 'lidl', name: 'Lidl', url: 'https://www.lidl.hr/' },
  { code: 'ntl', name: 'NTL', url: 'https://ntl.hr/aktualna-ponuda/', leaflets: true },
  { code: 'plodine', name: 'Plodine', url: 'https://www.plodine.hr/aktualni-katalozi', leaflets: true },
  { code: 'spar', name: 'Spar', url: 'https://www.spar.hr/' },
  { code: 'studenac', name: 'Studenac', url: 'https://www.studenac.hr/' },
  { code: 'tommy', name: 'Tommy', url: 'https://www.tommy.hr/' },
]
const FUEL = 'https://mzoe-gor.hr/'

export default function LeafletsPage() {
  const { data } = useApp()
  const mine = data?.settings.myChains ?? []
  const first = [...PAGES].sort((a, b) => Number(mine.includes(b.code)) - Number(mine.includes(a.code)))
  return (
    <div className="flex flex-col gap-6">
      <div>
        <PageTitle>Letci i gorivo</PageTitle>
        <p className="mt-2 text-ink-soft">Službene stranice lanaca otvaraju se u pregledniku.</p>
      </div>
      <section aria-labelledby="let-h">
        <h2 id="let-h" className="h-part mb-2">
          Letci lanaca
        </h2>
        <ul className="band-list divide-y divide-line">
          {first.map((p) => (
            <Out key={p.code} url={p.url} title={p.name} about={p.leaflets ? 'Aktualni katalozi' : 'Službena stranica, letak je na naslovnici'} />
          ))}
        </ul>
      </section>
      <section aria-labelledby="gas-h">
        <h2 id="gas-h" className="h-part mb-2">
          Cijene goriva
        </h2>
        <ul className="band-list">
          <Out url={FUEL} title="Službena tražilica cijena goriva" about="Ministarstvo gospodarstva, sve postaje u Hrvatskoj" />
        </ul>
      </section>
    </div>
  )
}

function Out({ url, title, about }: { url: string; title: string; about: string }) {
  return (
    <li>
      <a href={url} target="_blank" rel="noopener noreferrer" className="flex min-h-16 items-center justify-between gap-3 px-4 py-2 hover:bg-sea-wash focus-visible:-outline-offset-4">
        <span>
          <span className="block text-lg font-semibold leading-tight">{title}</span>
          <span className="block text-sm text-ink-soft">
            {about}
            <span className="sr-only">, otvara se u novom prozoru</span>
          </span>
        </span>
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="shrink-0 text-sea">
          <path d="M10 5H5v14h14v-5M14 4h6v6M20 4l-9 9" />
        </svg>
      </a>
    </li>
  )
}
