/**
 * A photo of a paper receipt made even: every point is compared with the paper around it, so that
 * shadows and a dark table no longer hide the letters. `rgba` as a canvas gives it; changed in place.
 */
export function flatten(rgba: Uint8ClampedArray, width: number, height: number) {
  const n = width * height
  const grey = new Float32Array(n)
  for (let i = 0; i < n; i++) grey[i] = 0.3 * rgba[i * 4] + 0.59 * rgba[i * 4 + 1] + 0.11 * rgba[i * 4 + 2]
  // Sums over rectangles from the corner, for quick averages of a square around each point.
  const w1 = width + 1
  const sum = new Float64Array(w1 * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += grey[y * width + x]
      sum[(y + 1) * w1 + x + 1] = sum[y * w1 + x + 1] + row
    }
  }
  const r = Math.max(8, Math.round(width / 40))
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(height, y + r + 1)
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(width, x + r + 1)
      const mean = (sum[y1 * w1 + x1] - sum[y0 * w1 + x1] - sum[y1 * w1 + x0] + sum[y0 * w1 + x0]) / ((y1 - y0) * (x1 - x0))
      // From 60 % of the surrounding brightness (letter) to 95 % (paper), stretched to the whole range.
      const v = ((grey[y * width + x] / Math.max(1, mean) - 0.6) / 0.35) * 255
      const i = (y * width + x) * 4
      rgba[i] = rgba[i + 1] = rgba[i + 2] = v
      rgba[i + 3] = 255
    }
  }
}
