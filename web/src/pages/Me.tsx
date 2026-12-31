import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useApp } from '../state/AppState'
import { useInstall } from '../lib/install'
import { isNative } from '../lib/native'
import { formatDateLong } from '../lib/format'
import { canShareFile, copyText, downloadFile, shareFile } from '../lib/giveOut'
import { deleteCopies } from '../lib/offline'
import { todayIso } from '../lib/spending'
import { reloadPage } from '../lib/update'
import { BACKUP_MAX_CHARS, makeBackup, ProfileStore, readBackup, type Backup } from '../storage/profileStore'
import { LocalDataNotice } from '../components/LocalDataNotice'
import { PageTitle, SampleDataNote } from '../components/bits'

export default function Me() {
  const { data, meta, api, deleteDeviceData } = useApp()
  const { state: installState, install } = useInstall()
  const [confirm, setConfirm] = useState(false)
  const [deleted, setDeleted] = useState(false)

  return (
    <div className="flex flex-col gap-6">
      <PageTitle>Moje</PageTitle>

      <Menu />
      <ThemeChoice />

      <LocalDataNotice variant="full" />
      <BackupSection />

      <section aria-labelledby="acc-h" className="band">
        <h2 id="acc-h" className="h-part">
          Račun nije potreban
        </h2>
        <p className="mt-1">
          Aplikaciju koristite bez prijave. Uskoro ćete se moći prijaviti Google računom i tako sačuvati košaricu i koristiti je na više uređaja. Kad se prvi put prijavite, pitat ćemo vas želite li ovu košaricu povezati s računom.
        </p>
        <button
          type="button"
          disabled
          aria-describedby="acc-soon"
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-3 rounded-lg border-2 border-line bg-paper font-semibold text-ink-soft"
        >
          <GoogleG />
          Prijava Google računom
        </button>
        <p id="acc-soon" className="mt-1 text-center text-sm text-ink-soft">
          Uskoro
        </p>
      </section>

      {!isNative && <section aria-labelledby="app-h" className="band">
        <h2 id="app-h" className="h-part">
          Aplikacija na početnom zaslonu
        </h2>
        {installState === 'installed' ? (
          <p className="mt-1">Aplikacija je instalirana na ovaj uređaj.</p>
        ) : installState === 'available' ? (
          <>
            <p className="mt-1">Dodajte Cijene na početni zaslon. Radi i bez interneta s cijenama koje ste već otvorili.</p>
            <button type="button" onClick={install} className="mt-3 min-h-12 w-full rounded-lg bg-sea font-semibold text-white hover:bg-sea-dark">
              Instaliraj aplikaciju
            </button>
          </>
        ) : (
          <p className="mt-1">
            U izborniku preglednika odaberite „Dodaj na početni zaslon” (Android) ili „Dijeli”, pa „Dodaj na početni zaslon” (iPhone).
          </p>
        )}
      </section>}

      <section aria-labelledby="data-h" className="band">
        <h2 id="data-h" className="h-part">
          Odakle su cijene
        </h2>
        <p className="mt-1">
          Trgovački lanci po zakonu svaki dan objavljuju cjenike. Prikazujemo ih uz datum objave, pa uvijek znate koliko je cijena stara.
        </p>
        {api.isSample && (
          <div className="mt-3 rounded-lg bg-tag/40 p-3 font-medium">
            <SampleDataNote />
          </div>
        )}
        {meta && (
          <table className="mt-3 w-full text-left">
            <caption className="sr-only">Datum zadnjeg cjenika po lancu</caption>
            <thead>
              <tr className="border-b border-line text-sm text-ink-soft">
                <th scope="col" className="py-2 font-semibold">Lanac</th>
                <th scope="col" className="py-2 font-semibold">Trgovina</th>
                <th scope="col" className="py-2 font-semibold">Zadnji cjenik</th>
              </tr>
            </thead>
            <tbody>
              {meta.chains.map((c) => (
                <tr key={c.code} className="border-b border-line last:border-0">
                  <th scope="row" className="py-2 font-semibold">{c.name}</th>
                  <td className="num py-2">{c.stores}</td>
                  <td className="py-2">{formatDateLong(c.price_date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3">Lokacija, popisi i sve ostalo što upišete ostaje na ovom uređaju. Poslužitelj dobiva samo pitanje, npr. koje su cijene u krugu od 3 km od odabranog mjesta, bez imena i bez prijave.</p>
        <p className="mt-3 font-semibold">Podaci: Cijene.dev</p>
        <p className="mt-1 text-sm text-ink-soft">Nema plaćenih oglasa ni sponzoriranih mjesta. Ako ih ikad bude, bit će jasno označeni.</p>
      </section>

      <section aria-labelledby="del-h" className="band">
        <h2 id="del-h" className="h-part">
          Obriši podatke s ovog uređaja
        </h2>
        <p className="mt-1">Briše sve popise, praćene proizvode, kartice, potrošnju i odabranu lokaciju. Ne može se vratiti.</p>
        {deleted && (
          <p role="status" className="mt-2 font-semibold text-ok">
            Podaci su obrisani.
          </p>
        )}
        {!confirm ? (
          <button type="button" onClick={() => (setConfirm(true), setDeleted(false))} className="mt-3 min-h-12 rounded-lg border-2 border-miss px-5 font-semibold text-miss">
            Obriši podatke
          </button>
        ) : (
          <div className="mt-3 flex flex-wrap gap-3" role="group" aria-label="Potvrda brisanja">
            <button
              type="button"
              onClick={async () => {
                await deleteDeviceData()
                await deleteCopies()
                setConfirm(false)
                setDeleted(true)
              }}
              className="min-h-12 rounded-lg bg-miss px-5 font-semibold text-white"
            >
              Da, obriši sve
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="min-h-12 px-3 font-semibold text-sea" autoFocus>
              Odustani
            </button>
          </div>
        )}
        {data && <p className="mt-4 text-xs text-ink-soft">Oznaka uređaja: {data.profile.id.slice(0, 13)}, od {formatDateLong(data.profile.createdAt.slice(0, 10))}</p>}
      </section>
    </div>
  )
}

const RESTORED = 'cijene-vraceno'

/** Everything the person keeps here, into a file (or a text) of their own, and back. */
function BackupSection() {
  const { data, storageError } = useApp()
  const [said, setSaid] = useState('')
  const [problem, setProblem] = useState('')
  const [text, setText] = useState('')
  const [asText, setAsText] = useState<string | null>(null)
  const [found, setFound] = useState<Backup | null>(null)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // Back on this page after a copy was loaded.
    try {
      if (sessionStorage.getItem(RESTORED)) setSaid('Podaci iz kopije su učitani.')
      sessionStorage.removeItem(RESTORED)
    } catch {
      /* no storage for the page: the data itself is there */
    }
  }, [])
  if (!data) return null

  const name = `cijene-kopija-${todayIso()}.txt`
  const tell = (ok: string, bad = '') => (setSaid(ok), setProblem(bad))

  async function share() {
    const ok = await shareFile(name, makeBackup(data!), 'Kopija podataka iz aplikacije Cijene')
    if (ok) tell('')
    else await copy()
  }
  async function copy() {
    const t = makeBackup(data!)
    if (await copyText(t)) tell('Kopija je u međuspremniku. Zalijepite je u bilješke ili poruku sebi i spremite.')
    else {
      setAsText(t) // the last way out: the person marks and copies it
      tell('')
    }
  }
  function read(t: string) {
    tell('')
    setFound(null)
    try {
      setFound(readBackup(t))
    } catch (e) {
      tell('', (e as Error).message)
    }
  }
  async function pick(f: File | undefined) {
    if (!f) return
    if (f.size > BACKUP_MAX_CHARS * 2) return tell('', 'Ova je datoteka prevelika da bi bila kopija podataka iz aplikacije Cijene.')
    try {
      read(await f.text())
    } catch {
      tell('', 'Datoteku nije moguće pročitati. Pokušajte je odabrati ponovno.')
    }
  }
  async function restore() {
    const store = new ProfileStore()
    try {
      await store.restore(data!.profile.id, found!)
    } catch {
      return tell('', 'Učitavanje nije uspjelo. Dosadašnji podaci su ostali kakvi jesu.')
    } finally {
      void store.close().catch(() => {})
    }
    try {
      sessionStorage.setItem(RESTORED, '1')
    } catch {
      /* only the message is lost */
    }
    reloadPage()
  }

  const quiet = 'min-h-12 rounded-lg border-2 border-sea px-5 font-semibold text-sea hover:bg-sea-wash'
  return (
    <section aria-labelledby="copy-h" className="band">
      <h2 id="copy-h" className="h-part">
        Sigurnosna kopija
      </h2>
      <p className="mt-1">Spremite popise, praćene proizvode, trgovine, kartice, potrošnju i postavke, pa ih učitajte na novom uređaju.</p>
      <p className="mt-1 text-sm text-ink-soft">U kopiji su i brojevi vaših kartica, zato je čuvajte kod sebe.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {!isNative && (
          <button type="button" onClick={() => (downloadFile(name, makeBackup(data)), tell(`Datoteka ${name} je među preuzimanjima.`))} className={quiet}>
            Spremi u datoteku
          </button>
        )}
        {canShareFile(name) && (
          <button type="button" onClick={share} className={quiet}>
            Pošalji kopiju
          </button>
        )}
        <button type="button" onClick={copy} className={quiet}>
          Kopiraj kao tekst
        </button>
      </div>
      {asText != null && (
        <label className="mt-3 block font-semibold">
          Označite cijeli tekst i kopirajte ga
          <textarea readOnly value={asText} onFocus={(e) => e.target.select()} rows={4} className="mt-1 block w-full rounded-lg border-2 border-line bg-card p-2 font-mono text-base font-normal" />
        </label>
      )}

      <h3 className="mt-5 text-lg font-semibold">Učitaj kopiju</h3>
      {storageError ? (
        <p className="mt-1">Ovaj preglednik ne dopušta spremanje podataka, pa kopiju ovdje nije moguće učitati.</p>
      ) : (
        <>
          <input ref={file} type="file" accept="text/plain,application/json,.txt,.json" aria-label="Datoteka s kopijom" className="sr-only" tabIndex={-1} onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ''))} />
          <button type="button" onClick={() => file.current?.click()} className={`mt-2 ${quiet}`}>
            Odaberi datoteku
          </button>
          <details className="mt-2">
            <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-sea underline underline-offset-4">Imam kopiju kao tekst</summary>
            <label className="block font-semibold">
              Zalijepite tekst kopije
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} autoCapitalize="off" autoCorrect="off" spellCheck={false} className="mt-1 block w-full rounded-lg border-2 border-line bg-card p-2 font-mono text-base font-normal" />
            </label>
            <button type="button" onClick={() => read(text)} disabled={!text.trim()} className={`mt-2 ${quiet} disabled:border-line disabled:text-ink-soft`}>
              Pregledaj kopiju
            </button>
          </details>
        </>
      )}
      {found && (
        <div role="group" aria-labelledby="swap-h" className="mt-4 rounded-lg border-2 border-miss p-4">
          <h4 id="swap-h" className="font-bold">
            Zamijeniti sadašnje podatke kopijom od {formatDateLong(found.savedAt.slice(0, 10))}?
          </h4>
          <p className="mt-2">
            <strong className="font-semibold">U kopiji:</strong> {contents(found.lists, found.settings)}.
          </p>
          <p className="mt-1">
            <strong className="font-semibold">Sada na uređaju:</strong> {contents(data.lists, data.settings)}.
          </p>
          <p className="mt-2">Sadašnji podaci nestaju i ne mogu se vratiti, osim ako ste i njih spremili.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={restore} className="min-h-12 rounded-lg bg-miss px-5 font-semibold text-white">
              Da, zamijeni podatke
            </button>
            <button type="button" onClick={() => setFound(null)} className="min-h-12 px-3 font-semibold text-sea" autoFocus>
              Odustani
            </button>
          </div>
        </div>
      )}
      <p role="status" className={said ? 'mt-3 font-semibold text-ok' : ''}>
        {said}
      </p>
      {problem && (
        <p role="alert" className="mt-3 font-semibold text-miss">
          {problem}
        </p>
      )}
    </section>
  )
}

function contents(lists: { items: unknown[] }[], s: Backup['settings']): string {
  return [
    `popisi ${lists.length} (artikli ${lists.reduce((n, l) => n + l.items.length, 0)})`,
    `praćeni proizvodi ${s.followed?.length ?? 0}`,
    `kartice ${s.cards?.length ?? 0}`,
    `kupnje ${s.spending?.length ?? 0}`,
  ].join(', ')
}

function Menu() {
  const { data } = useApp()
  const s = data?.settings
  if (!s) return null
  const n = (x: unknown[] | undefined) => x?.length ?? 0
  const compare = s.compare === 'chains' && n(s.myChains) ? `${n(s.myChains)} odabranih lanaca` : s.compare === 'stores' && n(s.myStores) ? `${n(s.myStores)} odabranih` : 'Sve u blizini'
  return (
    <nav aria-label="Moje stvari">
      <ul className="band-list divide-y divide-line">
        <Item to="/pracenje" title="Praćeni proizvodi" about={n(s.followed) ? `${n(s.followed)} na popisu` : 'Vidite kad pojeftine ili dođu na akciju'} />
        <Item to="/moje-trgovine" title="Moje trgovine i lanci" about={compare} />
        <Item to="/recepti" title="Recepti" about="Jela čiji sastojci idu u košaricu" />
        <Item to="/tjedni-plan" title="Tjedni plan" about="Jelo za svaki dan, jedan popis" />
        <Item to="/kartice" title="Kartice vjernosti" about={n(s.cards) ? `${n(s.cards)} spremljeno` : 'Barkod za blagajnu na mobitelu'} />
        <Item to="/potrosnja" title="Potrošnja" about="Kupnje i mjesečni plan" />
        <Item to="/kretanje-cijena" title="Kretanje cijena" about="Što poskupljuje, a što pojeftinjuje" />
        <Item to="/inflacija" title="Cijene kroz godine" about="Od svibnja 2025., obala i unutrašnjost, turistička sezona" />
        <Item to="/razlike" title="Razlike unutar lanca" about="Isti lanac, a druga cijena u drugoj trgovini" />
        <Item to="/letci" title="Letci i gorivo" about="Aktualni letci lanaca i cijene goriva" />
      </ul>
    </nav>
  )
}

function Item({ to, title, about }: { to: string; title: string; about: ReactNode }) {
  return (
    <li>
      <Link to={to} className="flex min-h-16 items-center justify-between gap-3 px-4 py-2 hover:bg-sea-wash focus-visible:-outline-offset-4">
        <span>
          <span className="block text-lg font-semibold leading-tight">{title}</span>
          <span className="block text-sm text-ink-soft">{about}</span>
        </span>
        <span aria-hidden="true" className="text-2xl text-sea">
          ›
        </span>
      </Link>
    </li>
  )
}

const THEMES = [
  { value: 'auto', label: 'Kao uređaj' },
  { value: 'light', label: 'Svijetlo' },
  { value: 'dark', label: 'Tamno' },
] as const

function ThemeChoice() {
  const { data, setSettings } = useApp()
  if (!data) return null // a choice made before the saved data is read would be lost
  const now = data.settings.theme ?? 'auto'
  return (
    <fieldset className="band">
      <legend className="h-part float-left mb-3 w-full">Izgled</legend>
      <div className="clear-both grid grid-cols-3 gap-2">
        {THEMES.map((t) => (
          <label
            key={t.value}
            className={`flex min-h-12 cursor-pointer items-center justify-center rounded-lg border-2 px-2 text-center font-semibold has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-sea ${
              now === t.value ? 'border-sea bg-sea text-white' : 'border-line hover:border-sea'
            }`}
          >
            <input type="radio" name="theme" checked={now === t.value} onChange={() => setSettings({ theme: t.value })} className="sr-only" />
            {t.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function GoogleG() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="opacity-60">
      <path fill="currentColor" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3zM12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22zM6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14zM12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10c.8-2.3 3-4.1 5.6-4.1z" />
    </svg>
  )
}
