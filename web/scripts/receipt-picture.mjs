// Draws a receipt of today as a photo: on a dark table, askew, with a shadow across it and noise.
import zxing from '@zxing/library'

const { MultiFormatWriter, BarcodeFormat } = zxing

export async function takeReceipt(page, withCode) {
  const [y, m, d] = new Date().toISOString().slice(0, 10).split('-')
  const text = `         KONZUM plus d.o.o.
      10000 Zagreb  OIB 12345678901

 Račun 1234/5/6    ${withCode ? '' : `${d}.${m}.${y}. 17:45`}
 ------------------------------------
 DUKAT TRAJ. MLIJ. 2,8% 1L
           2 x     1,59      3,18 A
 KRUH POLUBIJELI 600G        1,19 A
 KRAŠ DORINA ČOKOLADA 80G    1,49 B
   POPUST                   -0,50
 VEGETA PODRAVKA 500G        4,99 B
 ------------------------------------
 UKUPNO EUR                 10,35
 Kartica                    10,35`
  let code = null
  if (withCode) {
    const b = new MultiFormatWriter().encode(`https://porezna.gov.hr/rn?jir=2fd4affb-c702-4dd0-92c5-3f7d7cbb6eb3&datv=${y}${m}${d}_1745&izn=1035`, BarcodeFormat.QR_CODE, 0, 0, null)
    code = Array.from({ length: b.getHeight() }, (_, r) => Array.from({ length: b.getWidth() }, (_, c) => (b.get(c, r) ? 1 : 0)))
  }
  const url = await page.evaluate(
    ([text, code]) => {
      const lines = text.split('\n')
      const c = Object.assign(document.createElement('canvas'), { width: 1500, height: 1500 })
      const g = c.getContext('2d')
      g.fillStyle = '#5a4a3c'
      g.fillRect(0, 0, 1500, 1500)
      g.translate(220, 90)
      g.rotate(0.03)
      g.fillStyle = '#f4f2ec'
      g.fillRect(0, 0, 1040, lines.length * 52 + (code ? 400 : 60))
      g.fillStyle = '#3c3c40'
      g.font = '40px monospace'
      lines.forEach((l, i) => g.fillText(l, 20, 60 + i * 52))
      code?.forEach((row, y) => row.forEach((on, x) => on && g.fillRect(380 + x * 7, 780 + y * 7, 7, 7)))
      g.setTransform(1, 0, 0, 1, 0, 0)
      const shade = g.createLinearGradient(0, 0, 1500, 900)
      shade.addColorStop(0, 'rgba(0,0,0,.55)')
      shade.addColorStop(0.45, 'rgba(0,0,0,.45)')
      shade.addColorStop(0.5, 'rgba(0,0,0,.1)')
      shade.addColorStop(1, 'rgba(0,0,0,.25)')
      g.fillStyle = shade
      g.fillRect(0, 0, 1500, 1500)
      return c.toDataURL('image/jpeg', 0.8)
    },
    [text, code],
  )
  return Buffer.from(url.split(',')[1], 'base64')
}
