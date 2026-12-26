import { useState } from 'react'
import { useApp } from '../state/AppState'
import { barcode } from '../lib/barcode'
import { PageTitle } from '../components/bits'
import { ScanDialog, canScan } from '../components/ScanDialog'
import { DeleteButton } from '../components/DeleteButton'
import { newId, type LoyaltyCard } from '../storage/profileStore'

/** Shop loyalty cards, kept only on this device, ready to be scanned at the till. */
export default function CardsPage() {
  const { data, setSettings } = useApp()
  const cards = data?.settings.cards ?? []
  const [open, setOpen] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [scan, setScan] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function save(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !barcode(code)) {
      setError(!name.trim() ? 'Upišite ime trgovine ili kartice.' : 'Upišite broj s kartice: brojke i slova bez kvačica.')
      return
    }
    const card: LoyaltyCard = { id: newId('card'), name: name.trim().slice(0, 40), code: code.trim() }
    setSettings((s) => ({ cards: [...(s.cards ?? []), card] }))
    setName('')
    setCode('')
    setError(null)
    setOpen(card.id)
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <PageTitle>Kartice vjernosti</PageTitle>
        <p className="mt-2 text-ink-soft">Pokažite karticu na blagajni s mobitela. Brojevi ostaju samo na ovom uređaju.</p>
      </div>
      {cards.length > 0 && (
        <ul className="band-list divide-y divide-line">
          {cards.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                aria-expanded={open === c.id}
                onClick={() => setOpen(open === c.id ? null : c.id)}
                className="flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left text-lg font-semibold hover:bg-sea-wash"
              >
                <span className="min-w-0 break-words">{c.name}</span>
                <span className="shrink-0 text-base text-sea">{open === c.id ? 'Sakrij' : 'Pokaži'}</span>
              </button>
              {open === c.id && (
                <div className="px-4 pb-4">
                  <Barcode code={c.code} name={c.name} />
                  <p className="mt-2 text-sm text-ink-soft">Ako je čitač ne prepozna, pojačajte svjetlinu zaslona.</p>
                  <DeleteButton
                    className="mt-1"
                    label="Obriši karticu"
                    what={c.name}
                    onDelete={() => setSettings((s) => ({ cards: (s.cards ?? []).filter((x) => x.id !== c.id) }))}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={save} className="band flex flex-col gap-3" aria-labelledby="new-card-h">
        <h2 id="new-card-h" className="h-part">
          Nova kartica
        </h2>
        <label className="font-semibold">
          Trgovina
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" placeholder="npr. Konzum MultiPlusCard" className="mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal" />
        </label>
        <label className="font-semibold">
          Broj ispod barkoda
          <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" className="num mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal" />
        </label>
        {error && (
          <p role="alert" className="text-miss">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2.5 [&>*]:grow">
          {canScan() && (
            <button type="button" onClick={() => setScan(true)} className="min-h-12 rounded-lg border-2 border-sea px-4 font-semibold text-sea hover:bg-sea-wash">
              Skeniraj karticu
            </button>
          )}
          <button type="submit" className="min-h-12 rounded-lg bg-sea px-4 font-semibold text-white hover:bg-sea-dark">
            Spremi karticu
          </button>
        </div>
      </form>
      <ScanDialog
        card
        open={scan}
        onClose={() => setScan(false)}
        onCode={(c) => {
          setScan(false)
          setCode(c)
        }}
      />
    </div>
  )
}

/** Black on white in every theme: that is what the till's reader needs. */
function Barcode({ code, name }: { code: string; name: string }) {
  const widths = barcode(code)
  if (!widths) return <p className="num text-xl">{code}</p>
  const total = widths.reduce((a, b) => a + b, 0) + 20
  let x = 10
  return (
    <figure className="rounded-lg border border-line bg-[#fff] px-2 pb-2 pt-3 text-[#000]">
      <svg viewBox={`0 0 ${total} 50`} preserveAspectRatio="none" shapeRendering="crispEdges" role="img" aria-label={`Barkod kartice ${name}`} className="h-28 w-full">
        {widths.map((w, i) => {
          const at = x
          x += w
          return i % 2 === 0 ? <rect key={i} x={at} y="0" width={w} height="50" fill="#000" /> : null
        })}
      </svg>
      <figcaption className="num mt-1 text-center text-lg tracking-wide">{code}</figcaption>
    </figure>
  )
}
