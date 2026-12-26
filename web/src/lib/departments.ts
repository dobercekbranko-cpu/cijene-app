import type { ListItem } from './basket'
import { fold } from './text'

// The order in which most shops are walked; frozen food last, so that it does not thaw in the cart.
const DEPARTMENTS: [name: string, categories: string[]][] = [
  ['Voće i povrće', ['voce', 'povrce']],
  ['Kruh i peciva', ['kruh', 'peciva']],
  ['Meso i riba', ['piletina', 'meso', 'salame', 'kobasice', 'pastete', 'riba', 'riblje-konzerve']],
  ['Mliječno i jaja', ['mlijeko', 'jogurt', 'sir', 'maslac', 'vrhnje', 'jaja', 'deserti', 'biljni-napici']],
  ['Osnovne namirnice', ['brasno', 'secer', 'ulje', 'riza', 'tjestenina', 'gotova-jela', 'juhe', 'umaci', 'zacini', 'konzerve', 'pahuljice', 'slatki-namazi']],
  ['Slatko i slano', ['cokolada', 'keksi', 'bomboni', 'grickalice', 'orasasti']],
  ['Pića', ['voda', 'sokovi', 'gazirano', 'pivo', 'vino', 'zestoka', 'kava', 'caj']],
  ['Djeca', ['djecja-hrana', 'pelene']],
  ['Higijena i ljepota', ['kosa', 'tijelo', 'zubi', 'dezodoransi', 'lice', 'ulosci', 'brijanje', 'papir']],
  ['Zdravlje', ['vitamini', 'ljekarna']],
  ['Kućanstvo', ['rublje', 'posude', 'ciscenje', 'vrecice', 'svijece', 'kuhinja']],
  ['Ljubimci', ['macke', 'psi', 'zivotinje']],
  ['Ostalo', ['skola', 'igracke', 'odjeca', 'alat', 'tehnika', 'duhan', 'casopisi', 'vrt', 'dom', 'vatromet', 'pokloni', 'bonovi']],
  ['Smrznuto', ['sladoled', 'smrznuto-povrce', 'smrznuta-jela']],
]
const OF_CATEGORY = new Map(DEPARTMENTS.flatMap(([name, codes]) => codes.map((c) => [c, name] as const)))

// What a thing is, by the start of a word in its name. The word that comes first decides, because
// names mention other food too ("keks s mlijekom"); at the same place, the earlier row does.
const WORDS: [department: string, words: RegExp][] = [
  ['Smrznuto', /\b(sladoled|smrznut|zamrznut|ledo\b)/],
  ['Kućanstvo', /\b(krp[aeu]\b|deterdzent|omeksivac|vrecic|vrece|spuzv|folij|baterij|zarulj|svijec|salvet)/],
  ['Higijena i ljepota', /\b(sampon|sapun|gel za|zubn|toalet|wc\b|ulosci|ulozaka|dezodorans|krem[aeu] za|maramic|papirnat)/],
  ['Djeca', /\b(pelen|kasic)/],
  ['Ljubimci', /\b(hran[aeu] za (psa|pse|macku|macke|ptice)|pijesak za mack)/],
  ['Pića', /\b(vod[aeu]\b|sok(ovi?)?\b|cedevit|piv[oa]\b|vin[oa]\b|kav[aeu]\b|caj(evi)?\b|mineraln|cola\b|kola\b)/],
  ['Slatko i slano', /\b(cokolad|keks|bombon|cips|stapic|kikiriki|napolitank|lizalic|nesto (slatko|za desert))/],
  ['Kruh i peciva', /\b(kruh|peciv|kifl|burek|tort[aeu]\b|kolac|tost|zemlj|kroasan)/],
  ['Meso i riba', /\b(mes[oa]\b|mljeven|pilet|pilec|puret|svinj|junet|govedin|sunk|salam|kobasic|cevap|slanin|rib[aeu]\b|tun[aeu]\b|hrenovk|pastet|odrez)/],
  ['Mliječno i jaja', /\b(mlijek|jogurt|sir(a|evi)?\b|vrhnj|jaj[ae]\b|maslac|margarin|kefir)/],
  ['Osnovne namirnice', /\b(brasn|secer|soli?\b|ulj[ea]\b|riz[aeu]\b|tjestenin|tjest\b|spaget|krpice|fusil|penne|makaron|juh[aeu]\b|kecap|majonez|senf|ocat\b|octa\b|papar\b|zacin|grah\b|kvas|med\b|pekmez|pahuljic|kukuruz)/],
  ['Voće i povrće', /\b(voc[ea]\b|povrc|jabuk|banan|limun|naranc|mandarin|krump|luka?\b|cesnjak|rajcic|salat|mrkv|paprik|krastav|kupus|grozdj|krusk|jagod|spinat|tikvic|persin)/],
]

/** Where in the shop an item stands, as well as we can tell. */
export function departmentOf(item: Pick<ListItem, 'name' | 'category'>): string {
  const known = item.category && OF_CATEGORY.get(item.category)
  if (known) return known
  const text = fold(item.name)
  let best = 'Ostalo'
  let at = Infinity
  for (const [name, words] of WORDS) {
    const i = text.search(words)
    if (i >= 0 && i < at) [best, at] = [name, i]
  }
  return best
}

/** The items by department, in walking order; inside one, in the order they were added. */
export function byDepartment<T extends Pick<ListItem, 'name' | 'category'>>(items: T[]): { name: string; items: T[] }[] {
  return DEPARTMENTS.map(([name]) => ({ name, items: items.filter((i) => departmentOf(i) === name) })).filter((d) => d.items.length)
}
