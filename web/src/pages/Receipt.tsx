import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useApp } from '../state/AppState'
import { bestReading, parseReceipt, parseTaxCode, sizeOf, type Receipt } from '../lib/receipt'
import { checkReceipt, type Checked } from '../lib/checkReceipt'
import { readReceipt } from '../lib/readReceipt'
import { parseAmount, todayIso } from '../lib/spending'
import { formatDateLong, formatEur, formatSize, plural } from '../lib/format'
import { newId } from '../storage/profileStore'
import { PageTitle } from '../components/bits'

type Step = { at: 'start'; error?: string } | { at: 'reading'; share: number } | { at: 'read'; receipt: Receipt }

/** A picture of a receipt: read on the device, compared with the published prices, and added to
 *  the spending. The picture is neither sent nor kept. */
export default function ReceiptPage() {
  const { meta } = useApp()
  const [step, setStep] = useState<Step>({ at: 'start' })
  const work = useRef<AbortController | null>(null)
  useEffect(() => () => work.current?.abort(), [])

  async function read(file: File | undefined) {
    if (!file) return
    work.current?.abort()
    const mine = (work.current = new AbortController())
    setStep({ at: 'reading', share: 0 })
    try {
      const parse = (text: string) => parseReceipt(text, todayIso(), meta?.chains ?? [])
      const { texts, code } = await readReceipt(file, (text) => parse(text).complete, (share) => !mine.signal.aborted && setStep({ at: 'reading', share }), mine.signal)
      const receipt = bestReading(texts.map(parse))
      const tax = code ? parseTaxCode(code, receipt.total) : null
      if (tax) Object.assign(receipt, { date: tax.date, total: tax.total, complete: Math.abs(receipt.items.reduce((s, i) => s + i.paid, 0) - tax.total) < 0.015 })
      if (mine.signal.aborted) return
      setStep(receipt.total === null ? { at: 'start', error: 'Na slici nismo našli cijene. Poravnajte račun, slikajte ga izbliza i pri dobrom svjetlu.' } : { at: 'read', receipt })
    } catch {
      if (!mine.signal.aborted) setStep({ at: 'start', error: 'Sliku nismo uspjeli pročitati. Pokušajte s drugom slikom.' })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <PageTitle>Račun</PageTitle>
        <p className="mt-2 text-ink-soft">Slikajte račun: pročitat ćemo iznos i usporediti cijene s onima koje je lanac objavio. Slika ostaje na vašem uređaju.</p>
      </div>
      {step.at === 'start' && (
        <section aria-label="Slika računa" className="band flex flex-col gap-3">
          {step.error && (
            <p role="alert" className="text-miss">
              {step.error}
            </p>
          )}
          <Picker label="Slikaj račun" camera onPick={read} main />
          <Picker label="Odaberi sliku" onPick={read} />
          <p className="text-sm text-ink-soft">Može i snimka zaslona digitalnog računa. Prvi put se preuzima čitač teksta, oko 5 MB.</p>
        </section>
      )}
      {step.at === 'reading' && (
        <section aria-label="Čitanje računa" className="band">
          <p role="status" className="font-semibold">
            Čitam račun…
          </p>
          <div aria-hidden="true" className="mt-2 h-3 overflow-hidden rounded-full bg-line">
            <div className="h-full bg-sea" style={{ width: `${Math.max(4, step.share * 100)}%` }} />
          </div>
          <button type="button" onClick={() => (work.current?.abort(), setStep({ at: 'start' }))} className="mt-2 min-h-12 font-semibold text-sea">
            Odustani
          </button>
        </section>
      )}
      {step.at === 'read' && <Read r={step.receipt} onAgain={() => setStep({ at: 'start' })} />}
    </div>
  )
}

/** A file field that looks like a button; the camera one opens the camera on a phone. */
function Picker({ label, camera, main, onPick }: { label: string; camera?: boolean; main?: boolean; onPick: (f: File | undefined) => void }) {
  return (
    <label
      className={`flex min-h-12 cursor-pointer items-center justify-center rounded-lg px-4 font-semibold focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-sea ${main ? 'bg-sea text-white hover:bg-sea-dark' : 'border-2 border-sea text-sea hover:bg-sea-wash'}`}
    >
      {label}
      <input
        type="file"
        accept="image/*"
        capture={camera ? 'environment' : undefined}
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </label>
  )
}

function Read({ r, onAgain }: { r: Receipt; onAgain: () => void }) {
  const { meta, setSettings } = useApp()
  const today = todayIso()
  const [chain, setChain] = useState(r.chain ?? '')
  const [date, setDate] = useState(r.date ?? today)
  const [amount, setAmount] = useState(r.total === null ? '' : r.total.toFixed(2).replace('.', ','))
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  const name = meta?.chains.find((c) => c.code === chain)?.name

  function save(e: React.FormEvent) {
    e.preventDefault()
    const n = parseAmount(amount)
    if (n === null) return setError('Upišite iznos s računa, npr. 23,40.')
    setError('')
    setSettings((s) => ({ spending: [{ id: newId('buy'), date: date || today, amount: n, where: name ?? 'Ostalo' }, ...(s.spending ?? [])].slice(0, 5000) }))
    setSaved(`Spremljeno u potrošnju: ${formatEur(n)}.`)
  }

  const field = 'mt-1 min-h-12 w-full rounded-lg border-2 border-ink bg-card px-3 font-normal'
  return (
    <>
      <form onSubmit={save} aria-labelledby="rec-h" className="band flex flex-col gap-3">
        <h2 id="rec-h" className="h-part">
          Provjerite podatke
        </h2>
        <label className="font-semibold">
          Lanac
          <select value={chain} onChange={(e) => setChain(e.target.value)} className={field}>
            <option value="">Odaberite lanac</option>
            {meta?.chains.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end gap-2.5">
          <label className="w-2/5 shrink-0 font-semibold">
            Iznos u eurima
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`num ${field}`} />
          </label>
          <label className="min-w-0 grow font-semibold">
            Datum
            <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={field} />
          </label>
        </div>
        {!r.date && <p className="text-sm text-ink-soft">Datum nismo pročitali, pa piše današnji.</p>}
        {error && (
          <p role="alert" className="text-miss">
            {error}
          </p>
        )}
        {!saved && (
          <button type="submit" className="min-h-12 rounded-lg bg-sea px-4 font-semibold text-white hover:bg-sea-dark">
            Dodaj u potrošnju
          </button>
        )}
        <p role="status" className={saved ? 'font-semibold text-ok' : 'sr-only'}>
          {saved}
        </p>
        <div className="flex flex-wrap gap-x-5">
          {saved && (
            <Link to="/potrosnja" className="inline-flex min-h-11 items-center font-semibold text-sea underline underline-offset-4">
              Vidi potrošnju
            </Link>
          )}
          <button type="button" onClick={onAgain} className="min-h-11 font-semibold text-sea underline underline-offset-4">
            Drugi račun
          </button>
        </div>
      </form>
      {r.items.length > 0 && <Items key={`${chain} ${date}`} r={r} chain={chain} chainName={name} date={date || today} />}
    </>
  )
}

/** The products of the receipt; at a tap, against the chain's price list of that day. */
function Items({ r, chain, chainName, date }: { r: Receipt; chain: string; chainName?: string; date: string }) {
  const { api, meta } = useApp()
  const [done, setDone] = useState<Checked[] | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'ready' | 'failed'>('idle')
  const work = useRef<AbortController | null>(null)
  useEffect(() => () => work.current?.abort(), [])
  const latest = meta?.chains.find((c) => c.code === chain)?.price_date

  async function compare() {
    if (!latest) return
    const mine = (work.current = new AbortController())
    setState('busy')
    setDone([])
    try {
      await checkReceipt(api, chain, date, latest, r.items, setDone, mine.signal)
      if (!mine.signal.aborted) setState('ready')
    } catch {
      if (!mine.signal.aborted) setState('failed')
    }
  }

  const known = done?.filter((d) => d.found) ?? []
  const dearer = known.filter((d) => d.found!.over > 0)
  const extra = dearer.reduce((s, d) => s + d.found!.over * d.item.qty, 0)
  return (
    <section aria-labelledby="items-h" className="band">
      <h2 id="items-h" className="h-part">
        {r.items.length} {plural(r.items.length, 'stavka', 'stavke', 'stavki')} s računa
      </h2>
      {!r.complete && <p className="mt-1 text-ink-soft">Zbroj stavki ne odgovara iznosu računa, pa neka možda nedostaje ili je krivo pročitana.</p>}
      <div role="status" className="mt-2">
        {state === 'busy' && `Uspoređujem ${done?.length ?? 0} od ${r.items.length}…`}
        {state === 'ready' && (
          <p className="text-lg">
            Prepoznato {known.length} od {r.items.length}.{' '}
            {known.length > 0 &&
              (dearer.length ? (
                <strong>
                  {dearer.length} {plural(dearer.length, 'stavka je skuplja', 'stavke su skuplje', 'stavki je skuplje')} nego u cjeniku, ukupno {formatEur(extra)}.
                </strong>
              ) : (
                <strong>Ništa niste platili više nego što piše u cjeniku.</strong>
              ))}
          </p>
        )}
        {state === 'failed' && <p className="text-miss">Usporedba nije uspjela. Provjerite internetsku vezu.</p>}
      </div>
      <ul className="mt-2 divide-y divide-line border-y border-line">
        {r.items.map((item, i) => (
          <li key={i} className="py-2">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 break-words font-semibold">
                {item.name}
                {item.qty !== 1 && <span className="num font-normal text-ink-soft"> × {String(item.qty).replace('.', ',')}</span>}
              </span>
              <span className="num shrink-0 font-semibold">{formatEur(item.paid)}</span>
            </div>
            {done?.[i] && <Verdict c={done[i]} />}
          </li>
        ))}
      </ul>
      {state !== 'busy' && state !== 'ready' && (
        <button
          type="button"
          onClick={compare}
          disabled={!latest}
          className="mt-3 min-h-12 w-full rounded-lg bg-sea px-4 font-semibold text-white hover:bg-sea-dark disabled:bg-line disabled:text-ink"
        >
          {latest ? `Usporedi s cjenikom: ${chainName}` : 'Prvo odaberite lanac'}
        </button>
      )}
      <p className="mt-3 text-sm text-ink-soft">
        {state === 'ready'
          ? 'Proizvode tražimo po nazivu, pa provjerite je li pronađen pravi. Popusti za članove kluba nisu uvijek u cjeniku.'
          : 'Za usporedbu se šalju samo nazivi proizvoda, kao kod pretrage.'}
      </p>
    </section>
  )
}

function Verdict({ c }: { c: Checked }) {
  const f = c.found
  if (!f) return <p className="text-sm text-ink-soft">Nema u cjeniku ili nije prepoznato</p>
  const range = f.high > f.low ? `${formatEur(f.low)} do ${formatEur(f.high)}` : formatEur(f.low)
  return (
    <p className="text-sm">
      <Link to={`/proizvod/${encodeURIComponent(f.product.key)}`} className="text-sea underline underline-offset-4">
        {[f.product.name, sizeOf(f.product.name) === null && formatSize(f.product.quantity, f.product.unit)].filter(Boolean).join(', ')}
      </Link>
      <span className="block">
        U cjeniku od {formatDateLong(f.date)} <span className="num">{range}</span>.{' '}
        {f.over > 0 ? (
          <strong className="text-miss">Platili ste {formatEur(f.over)} više{c.item.qty !== 1 ? ' po komadu ili kilogramu' : ''}.</strong>
        ) : f.over < 0 ? (
          <strong className="text-ok">Platili ste {formatEur(-f.over)} manje.</strong>
        ) : (
          'Cijena odgovara.'
        )}
      </span>
    </p>
  )
}
