import { describe, expect, it } from 'vitest'
import { BitArray, Code128Reader, EAN13Reader } from '@zxing/library'
import { barcode, eanCheck } from './barcode'

/** Reads the drawn bars back with the same library the camera uses. */
function read(widths: number[], reader: { decodeRow(n: number, row: BitArray, hints?: unknown): { getText(): string } }): string {
  const quiet = 12
  const row = new BitArray(widths.reduce((a, b) => a + b, 0) + 2 * quiet)
  let x = quiet
  widths.forEach((w, i) => {
    for (let k = 0; k < w; k++, x++) if (i % 2 === 0) row.set(x)
  })
  return reader.decodeRow(0, row).getText()
}

describe('card barcodes', () => {
  it('draws EAN-13 that reads back the same', () => {
    for (let first = 0; first < 10; first++) {
      const start = `${first}85012345678`
      const code = start + eanCheck(start)
      expect(read(barcode(code)!, new EAN13Reader() as never)).toBe(code)
    }
  })
  it('draws every sign of Code 128 that reads back the same', () => {
    const signs = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('')
    for (let i = 0; i < signs.length; i += 10) {
      const part = 'x' + signs.slice(i, i + 10) + 'x'
      expect(read(barcode(part)!, new Code128Reader() as never)).toBe(part)
    }
    for (let i = 0; i < 100; i += 5) {
      const part = Array.from({ length: 5 }, (_, k) => String(i + k).padStart(2, '0')).join('')
      expect(read(barcode(part)!, new Code128Reader() as never)).toBe(part)
    }
    for (const t of ['123', '12345', 'AB12345678', '9385000123', '1234567890123456789'])
      expect(read(barcode(t)!, new Code128Reader() as never)).toBe(t)
  })
  it('refuses what cannot be drawn', () => {
    expect(barcode('')).toBeNull()
    expect(barcode('šć')).toBeNull()
  })
})
