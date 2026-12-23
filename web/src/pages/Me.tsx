import { useState } from 'react'
import { useApp } from '../state/AppState'
import { useInstall } from '../lib/install'
import { formatDateLong } from '../lib/format'
import { LocalDataNotice } from '../components/LocalDataNotice'
import { PageTitle, SampleDataNote } from '../components/bits'

export default function Me() {
  const { data, meta, api, deleteDeviceData } = useApp()
  const { state: installState, install } = useInstall()
  const [confirm, setConfirm] = useState(false)
  const [deleted, setDeleted] = useState(false)

  return (
    <div className="flex flex-col gap-6">
      <PageTitle>Moji podaci</PageTitle>

      <LocalDataNotice variant="full" />

      <section aria-labelledby="acc-h" className="rounded-2xl border border-line bg-card p-5">
        <h2 id="acc-h" className="font-display text-xl font-bold">
          Račun nije potreban
        </h2>
        <p className="mt-1">
          Aplikaciju koristite bez prijave. Uskoro ćete se moći prijaviti Google računom i tako sačuvati košaricu i koristiti je na više uređaja. Kad se prvi put prijavite, pitat ćemo vas želite li ovu košaricu povezati s računom.
        </p>
        <button
          type="button"
          disabled
          aria-describedby="acc-soon"
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border-2 border-line bg-paper font-semibold text-ink-soft"
        >
          <GoogleG />
          Prijava Google računom
        </button>
        <p id="acc-soon" className="mt-1 text-center text-sm text-ink-soft">
          Uskoro
        </p>
      </section>

      <section aria-labelledby="app-h" className="rounded-2xl border border-line bg-card p-5">
        <h2 id="app-h" className="font-display text-xl font-bold">
          Aplikacija na početnom zaslonu
        </h2>
        {installState === 'installed' ? (
          <p className="mt-1">Aplikacija je instalirana na ovaj uređaj.</p>
        ) : installState === 'available' ? (
          <>
            <p className="mt-1">Dodajte Cijene na početni zaslon. Radi i bez interneta s cijenama koje ste već otvorili.</p>
            <button type="button" onClick={install} className="mt-3 min-h-12 w-full rounded-xl bg-sea font-semibold text-white hover:bg-sea-dark">
              Instaliraj aplikaciju
            </button>
          </>
        ) : (
          <p className="mt-1">
            U izborniku preglednika odaberite „Dodaj na početni zaslon” (Android) ili „Dijeli”, pa „Dodaj na početni zaslon” (iPhone).
          </p>
        )}
      </section>

      <section aria-labelledby="data-h" className="rounded-2xl border border-line bg-card p-5">
        <h2 id="data-h" className="font-display text-xl font-bold">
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
        <p className="mt-3 font-semibold">Podaci: Cijene.dev</p>
        <p className="mt-1 text-sm text-ink-soft">Nema plaćenih oglasa ni sponzoriranih mjesta. Ako ih ikad bude, bit će jasno označeni.</p>
      </section>

      <section aria-labelledby="del-h" className="rounded-2xl border border-line bg-card p-5">
        <h2 id="del-h" className="font-display text-xl font-bold">
          Obriši podatke s ovog uređaja
        </h2>
        <p className="mt-1">Briše košaricu, odabranu lokaciju i udaljenost. Ne može se vratiti.</p>
        {deleted && (
          <p role="status" className="mt-2 font-semibold text-ok">
            Podaci su obrisani.
          </p>
        )}
        {!confirm ? (
          <button type="button" onClick={() => (setConfirm(true), setDeleted(false))} className="mt-3 min-h-12 rounded-xl border-2 border-miss px-5 font-semibold text-miss">
            Obriši podatke
          </button>
        ) : (
          <div className="mt-3 flex flex-wrap gap-3" role="group" aria-label="Potvrda brisanja">
            <button
              type="button"
              onClick={async () => {
                await deleteDeviceData()
                setConfirm(false)
                setDeleted(true)
              }}
              className="min-h-12 rounded-xl bg-miss px-5 font-semibold text-white"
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

function GoogleG() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" className="opacity-60">
      <path fill="currentColor" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3zM12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22zM6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14zM12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10c.8-2.3 3-4.1 5.6-4.1z" />
    </svg>
  )
}
