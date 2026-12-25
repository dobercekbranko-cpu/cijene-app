// Draws a loyalty card's barcode as a row of bar and gap widths (bar first).
// 13 digits with a right check digit: EAN-13, as printed on most cards. Anything else: Code 128.

const EAN_L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112']
/** Which of the left six digits are mirrored (G), by the first digit. */
const EAN_FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']

export function eanCheck(first12: string): number {
  const sum = [...first12].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10
}

function ean13(code: string): string {
  const first = EAN_FIRST[Number(code[0])]
  const mirrored = (w: string) => [...w].reverse().join('')
  // A left digit starts with a gap, so its widths follow the guard's last bar directly.
  const left = [...code.slice(1, 7)].map((d, i) => (first[i] === 'L' ? EAN_L[Number(d)] : mirrored(EAN_L[Number(d)]))).join('')
  const right = [...code.slice(7)].map((d) => EAN_L[Number(d)]).join('')
  return '111' + left + '11111' + right + '111'
}

const C128 =
  '212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232'
const pattern = (n: number) => C128.slice(n * 6, n * 6 + 6)
const START_B = 104
const START_C = 105
const TO_B = 100
const TO_C = 99
const STOP = '2331112'

function code128(text: string): string {
  const out: number[] = []
  let set: 'B' | 'C' | null = null
  for (let i = 0; i < text.length; ) {
    const digits = /^\d+/.exec(text.slice(i))?.[0].length ?? 0
    const wantC = set === 'C' ? digits >= 2 : digits >= 4 && digits % 2 === 0
    if (wantC) {
      if (set !== 'C') out.push(set ? TO_C : START_C)
      set = 'C'
      out.push(Number(text.slice(i, i + 2)))
      i += 2
    } else {
      if (set !== 'B') out.push(set ? TO_B : START_B)
      set = 'B'
      out.push(text.charCodeAt(i) - 32)
      i += 1
    }
  }
  const check = out.reduce((s, v, i) => s + v * Math.max(1, i), 0) % 103
  return [...out, check].map(pattern).join('') + STOP
}

/** Widths of bars and gaps in turn, or null when the code cannot be drawn. */
export function barcode(code: string): number[] | null {
  const text = code.trim()
  if (/^\d{13}$/.test(text) && eanCheck(text.slice(0, 12)) === Number(text[12])) return [...ean13(text)].map(Number)
  if (!text || text.length > 40 || !/^[\x20-\x7e]+$/.test(text)) return null
  return [...code128(text)].map(Number)
}
