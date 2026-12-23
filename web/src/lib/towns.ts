import { fold } from './text'

/** Towns people can type instead of using GPS. Centre points, good enough for a radius search. */
export const TOWNS: { name: string; lat: number; lon: number }[] = [
  { name: 'Zagreb, centar', lat: 45.8131, lon: 15.9775 },
  { name: 'Zagreb, Novi Zagreb', lat: 45.7805, lon: 15.9845 },
  { name: 'Zagreb, Dubrava', lat: 45.8289, lon: 16.0567 },
  { name: 'Zagreb, Trešnjevka', lat: 45.8007, lon: 15.9483 },
  { name: 'Split', lat: 43.5081, lon: 16.4402 },
  { name: 'Rijeka', lat: 45.3271, lon: 14.4422 },
  { name: 'Osijek', lat: 45.5550, lon: 18.6955 },
  { name: 'Zadar', lat: 44.1194, lon: 15.2314 },
  { name: 'Pula', lat: 44.8666, lon: 13.8496 },
  { name: 'Slavonski Brod', lat: 45.1603, lon: 18.0156 },
  { name: 'Karlovac', lat: 45.4929, lon: 15.5553 },
  { name: 'Varaždin', lat: 46.3057, lon: 16.3366 },
  { name: 'Šibenik', lat: 43.7350, lon: 15.8952 },
  { name: 'Sisak', lat: 45.4661, lon: 16.3783 },
  { name: 'Velika Gorica', lat: 45.7120, lon: 16.0758 },
  { name: 'Vinkovci', lat: 45.2883, lon: 18.8047 },
  { name: 'Vukovar', lat: 45.3433, lon: 19.0026 },
  { name: 'Dubrovnik', lat: 42.6507, lon: 18.0944 },
  { name: 'Bjelovar', lat: 45.8986, lon: 16.8423 },
  { name: 'Koprivnica', lat: 46.1628, lon: 16.8275 },
  { name: 'Požega', lat: 45.3403, lon: 17.6853 },
  { name: 'Čakovec', lat: 46.3844, lon: 16.4339 },
  { name: 'Đakovo', lat: 45.3100, lon: 18.4098 },
  { name: 'Samobor', lat: 45.8011, lon: 15.7110 },
  { name: 'Zaprešić', lat: 45.8564, lon: 15.8078 },
  { name: 'Virovitica', lat: 45.8319, lon: 17.3839 },
  { name: 'Kaštela', lat: 43.5500, lon: 16.3500 },
  { name: 'Solin', lat: 43.5400, lon: 16.4900 },
  { name: 'Poreč', lat: 45.2259, lon: 13.5950 },
  { name: 'Makarska', lat: 43.2969, lon: 17.0178 },
]

export function findTowns(query: string, limit = 6) {
  const q = fold(query.trim())
  if (!q) return []
  return TOWNS.filter((t) => fold(t.name).includes(q)).slice(0, limit)
}
