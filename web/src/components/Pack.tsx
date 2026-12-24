import { fold } from '../lib/text'

// Most products have no photo we may show. Instead of a hole on the shelf they get a plain pack in
// the right shape with the first word of the name on its label. Decoration only: never read out.

type Shape = 'carton' | 'bottle' | 'bag' | 'box' | 'jar'
const TINTS = ['#c5dade', '#e2d6bd', '#cfddc6', '#e6cfc5', '#cdd4e4']

function pick(text: string, n: number): number {
  let h = 7
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h % n
}

export function packShape(name: string, unit: string | null): Shape {
  const n = fold(name)
  if (/mlijek|jogurt|kefir|vrhnj/.test(n)) return 'carton'
  if (/ulje|sok\b|voda|piv[oa]\b|vino\b|sirup|ocat|cola|sampon|deterdz/.test(n)) return 'bottle'
  if (/kava|dzem|pekmez|med\b|umak|kras?tav|ajvar|majonez|pastet|tuna|sardin/.test(n)) return 'jar'
  if (/kruh|brasno|secer|riza|cips|smoki|tjestenin|spag|banan|jabuk|krumpir|luk\b/.test(n)) return 'bag'
  if (unit === 'l' || unit === 'ml') return 'bottle'
  if (unit === 'kg' || unit === 'g') return pick(n, 2) ? 'box' : 'bag'
  return 'box'
}

const OWN_LABEL = /konzum|kaufland|\bspar\b|lidl|tommy|plodine|studenac|vlastit|pekara|proizvod/

/** The word on the label: the brand if there is one, else the first real word of the name. */
export function packWord(name: string, brand: string | null): string {
  // A chain's own label says little on a shelf: "Pastrva", not "Konzum".
  if (brand && OWN_LABEL.test(fold(brand))) brand = null
  if (brand && brand.length <= 11) return brand
  const words = `${brand ?? ''} ${name}`.split(/[^\p{L}\d&'-]+/u).filter((w) => /\p{L}{2}/u.test(w))
  const w = words[0] ?? ''
  return w.length > 11 ? w.slice(0, 10) + '.' : w
}

const LABEL_Y: Record<Shape, number> = { carton: 40, bottle: 46, bag: 38, box: 34, jar: 40 }

export function Pack({ name, brand, unit, className = '' }: { name: string; brand: string | null; unit: string | null; className?: string }) {
  const shape = packShape(name, unit)
  const word = packWord(name, brand)
  const tint = TINTS[pick(word || name, TINTS.length)]
  const size = Math.min(19, 38 / (0.44 * Math.max(3, word.length)))
  const y = LABEL_Y[shape]
  const edge = { fill: tint, stroke: '#4a5d70', strokeWidth: 1.4, strokeLinejoin: 'round' as const }
  return (
    <svg aria-hidden="true" viewBox="0 0 64 80" className={className} preserveAspectRatio="xMidYMax meet">
      {shape === 'carton' && (
        <>
          <path d="M22 4h20v8H22z" {...edge} />
          <path d="M11 27 21 12h22l10 15v52.3H11z" {...edge} />
          <path d="M11 27h42" stroke="#4a5d70" strokeWidth="1.4" />
        </>
      )}
      {shape === 'bottle' && (
        <>
          <path d="M26 2h12v7H26z" fill="#4a5d70" />
          <path d="M27 9h10v8c0 7 13 9 13 22v36a4.3 4.3 0 0 1-4.3 4.3H18.3A4.3 4.3 0 0 1 14 75V39c0-13 13-15 13-22z" {...edge} />
        </>
      )}
      {shape === 'bag' && (
        <>
          <path d="M13 12c-2 20-4 44-3 63a4.3 4.3 0 0 0 4.3 4.3h35.400A4.3 4.3 0 0 0 54 75c1-19-1-43-3-63z" {...edge} />
          <path d="M12 5h40v7H12z" {...edge} />
        </>
      )}
      {shape === 'box' && (
        <>
          <path d="M9 18h46v61.3H9z" {...edge} />
          <path d="m9 18 6-7h34l6 7z" {...edge} />
        </>
      )}
      {shape === 'jar' && (
        <>
          <path d="M16 14h32v9H16z" fill="#4a5d70" />
          <path d="M17 23h30c4 3 6 6 6 11v41a4.3 4.3 0 0 1-4.3 4.3H15.3A4.3 4.3 0 0 1 11 75V34c0-5 2-8 6-11z" {...edge} />
        </>
      )}
      <rect x="12.5" y={y} width="39" height="21" fill="#fff" />
      <text
        x="32"
        y={y + 10.5 + size * 0.34}
        textAnchor="middle"
        fontSize={size}
        fontWeight="800"
        fill="#102a43"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        {word}
      </text>
    </svg>
  )
}
