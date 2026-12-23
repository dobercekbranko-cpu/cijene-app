// Draws the app icon (a yellow shelf tag on Adriatic ink) as PNG files, with no
// image libraries: pixels are computed here and packed with Node's zlib.
// Run: node scripts/make-icons.mjs   (writes public/icons/*.png)
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'

const INK = [16, 42, 67]
const TAG = [255, 210, 63]
const TAG_DEEP = [242, 183, 5]

function crc32(buf) {
  let c, crc = 0xffffffff
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

// Signed-distance helpers in a 0..1 unit square.
const roundRect = (x, y, cx, cy, hw, hh, r) => {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

/** Colour of one point. scale shrinks the tag for maskable icons; rounded gives the background rounded corners. */
function shade(x, y, { scale, rounded }) {
  if (rounded && roundRect(x, y, 0.5, 0.5, 0.5, 0.5, 0.2) > 0) return null
  // Rotate around the centre by -12 degrees, then scale.
  const a = (12 * Math.PI) / 180
  const dx = (x - 0.5) / scale, dy = (y - 0.5) / scale
  const u = 0.5 + dx * Math.cos(a) - dy * Math.sin(a)
  const v = 0.5 + dx * Math.sin(a) + dy * Math.cos(a)
  const inTag = roundRect(u, v, 0.5, 0.52, 0.36, 0.2, 0.06) <= 0
  if (inTag) {
    if (Math.hypot(u - 0.23, v - 0.52) < 0.05) return INK // punched hole
    // Two bars: price lines on the tag.
    if (roundRect(u, v, 0.58, 0.45, 0.17, 0.045, 0.03) <= 0) return INK
    if (roundRect(u, v, 0.53, 0.6, 0.12, 0.03, 0.02) <= 0) return INK
    if (v > 0.66) return TAG_DEEP
    return TAG
  }
  return INK
}

function render(size, opts) {
  const S = 4 // supersampling for smooth edges
  const out = Buffer.alloc(size * size * 4)
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, n = 0
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const c = shade((px + (sx + 0.5) / S) / size, (py + (sy + 0.5) / S) / size, opts)
          if (c) { r += c[0]; g += c[1]; b += c[2]; n++ }
        }
      }
      const i = (py * size + px) * 4
      if (n) { out[i] = r / n; out[i + 1] = g / n; out[i + 2] = b / n }
      out[i + 3] = Math.round((n / (S * S)) * 255)
    }
  }
  return png(size, out)
}

mkdirSync(new URL('../public/icons/', import.meta.url), { recursive: true })
const write = (name, size, opts) => writeFileSync(new URL(`../public/icons/${name}`, import.meta.url), render(size, opts))
write('icon-192.png', 192, { scale: 1, rounded: true })
write('icon-512.png', 512, { scale: 1, rounded: true })
write('icon-maskable-512.png', 512, { scale: 0.72, rounded: false })
write('apple-touch-icon.png', 180, { scale: 0.9, rounded: false })
console.log('icons written')
