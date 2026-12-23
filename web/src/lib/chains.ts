// One colour per chain, for the small square beside its name, the map pin and the chart line.
// The name is always written next to it, so nothing depends on seeing the colour.
const COLORS: Record<string, string> = {
  konzum: '#c8102e',
  kaufland: '#8a1538',
  spar: '#00843d',
  lidl: '#0050aa',
  tommy: '#c2410c',
  ktc: '#6d28d9',
  boso: '#0f766e',
  ribola: '#0369a1',
  eurospin: '#1e3a8a',
  pivac: '#9f1239',
  zabac: '#4d7c0f',
  stanic: '#a16207',
  roto: '#7c2d12',
  dukat: '#1d4ed8',
  plodine: '#b91c1c',
  studenac: '#15803d',
}
// Any other chain gets one of these, always the same one. All readable on white.
const OTHERS = ['#7e22ce', '#0e7490', '#92400e', '#be185d', '#3f6212', '#4338ca', '#9a3412', '#155e75']

export function chainColor(code: string): string {
  const known = COLORS[code]
  if (known) return known
  let h = 0
  for (const c of code) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return OTHERS[h % OTHERS.length]
}
