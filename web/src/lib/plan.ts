import type { CijeneApi, NearQuery, SearchResult } from '../api'
import type { PlanSetting } from '../storage/profileStore'
import { addToList, MAX_BASKET_ITEMS, MAX_QTY, money, normalizeListItem, type ListItem } from './basket'
import { formatSize } from './format'
import { fold } from './text'
import { amountText, clampPortions, inBase, itemOf, NEVER, PORTIONS, recipeById, RECIPES, scaled, weight, type ItemId, type Recipe } from './recipes'

// ---------------------------------------------------------------------------
// What the dishes need
// ---------------------------------------------------------------------------

/** One thing to buy, for one dish or for the whole week. */
export interface Need {
  id: ItemId
  /** In g, ml or pieces; 0 = to taste. */
  amount: number
  text: string
}

export interface Dish {
  recipe: Recipe
  portions: number
}

/** Everything the dishes need, the same ingredient added up. What is usually at home comes last. */
export function needs(dishes: Dish[]): Need[] {
  const sum = new Map<ItemId, number>()
  for (const { recipe, portions } of dishes)
    for (const ing of recipe.ingredients) {
      const a = scaled(ing, portions)
      sum.set(ing[0], (sum.get(ing[0]) ?? 0) + (a ? inBase(ing[0], a.amount, a.unit) : 0))
    }
  const single = dishes.length === 1 ? dishes[0] : null
  const list = [...sum].map(([id, amount]) => {
    const item = itemOf(id)
    const ing = single?.recipe.ingredients.find((i) => i[0] === id)
    const text = ing && single ? amountText(ing, single.portions) : !amount ? 'po želji' : item.pieces ? `${amount} kom` : weight(amount, item.fluid)
    return { id, amount, text }
  })
  return [...list.filter((n) => !itemOf(n.id).home), ...list.filter((n) => itemOf(n.id).home)]
}

// ---------------------------------------------------------------------------
// Choosing products
// ---------------------------------------------------------------------------

export type Found = Pick<SearchResult, 'key' | 'name' | 'quantity' | 'unit' | 'min_price' | 'per_kg' | 'category' | 'similar_group'> & { chains?: string[] }

export interface Choice {
  product: Found
  /** Whole packs to buy; 0 for goods weighed in the shop. */
  packs: number
  /** For weighed goods the price of the needed amount, else of the whole packs. */
  cost: number
  /** What goes on the shopping list: packs, or whole kilos. */
  qty: number
}

/** Is this product that ingredient, going by its name and category? */
export function fits(id: ItemId, p: Pick<Found, 'name' | 'category'>): boolean {
  const item = itemOf(id)
  if (p.category && !item.cats.includes(p.category)) return false
  const name = fold(p.name).replace(/\s+/g, ' ')
  return item.is.test(name) && !item.not?.test(name) && !NEVER.test(name)
}

const BASE: Record<string, number> = { kg: 1000, g: 1, l: 1000, dl: 100, ml: 1 }
const num = (s: string) => Number(s.replace(',', '.'))

/** Pack size in the ingredient's own measure, or null when nothing says it. */
export function packSize(id: ItemId, p: Pick<Found, 'name' | 'quantity' | 'unit'>): number | null {
  const item = itemOf(id)
  const from = (n: number, unit: string): number | null => {
    if (!(n > 0)) return null
    if (item.pieces) return unit === 'kom' ? n : null
    if (unit === 'kom') return item.kom ? n * item.kom : null
    return BASE[unit] ? n * BASE[unit] : null
  }
  const given = p.quantity && p.unit ? from(num(p.quantity), p.unit) : null
  if (given) return given
  const name = p.name.toLowerCase()
  const m = /(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*(kg|dl|ml|g|l|kom)(?![\p{L}\d])/u.exec(name)
  const said = m ? from(num(m[2]) * Number(m[1] ?? 1), m[3]) : null
  if (said) return said
  const count = item.pieces ? /(?:^|\D)(\d+)\s*\/\s*1(?!\d)/.exec(name) : null
  return count ? Number(count[1]) : null
}

/**
 * The products that fit an ingredient, the most sensible first: usual pack sizes before giant
 * and tiny ones, known sizes before unknown ones, then whatever costs least for the amount
 * needed, and among equals the lower price per kilo or litre.
 */
export function choose(need: Need, found: Found[]): Choice[] {
  const item = itemOf(need.id)
  const rows: (Choice & { rank: number; per: number })[] = []
  for (const product of found) {
    const price = product.min_price
    if (price == null || price <= 0 || !fits(need.id, product)) continue
    // A product of one chain with nothing similar elsewhere would leave every other shop without it.
    const lone = product.similar_group == null && (product.chains?.length ?? 1) < 3
    const unsure = (product.category ? 0 : 1) + (lone ? 1 : 0)
    if (product.per_kg || (product.unit === 'kg' && !product.quantity)) {
      if (item.pieces) continue
      // The list knows only whole kilos: for a head of garlic a pack is the truer price.
      const kilos = Math.max(need.amount, 50) / 1000
      rows.push({ product, packs: 0, cost: money(price * kilos), qty: Math.max(1, Math.ceil(kilos - 0.25)), rank: (kilos < 0.5 ? 1 : 0) + unsure, per: price })
      continue
    }
    const size = packSize(need.id, product)
    if (size == null) {
      rows.push({ product, packs: 1, cost: price, qty: 1, rank: 6 + unsure, per: price })
      continue
    }
    // A tenth of a pack too little is close enough: a 400 g tin where the recipe says 420 g.
    const packs = Math.max(1, Math.ceil(need.amount / size - 0.1))
    if (packs > MAX_QTY || size > item.pack * 6) continue
    const usual = size >= item.pack / 2 && size <= item.pack * 2.5
    rows.push({ product, packs, cost: money(price * packs), qty: packs, rank: (usual ? 0 : packs <= 6 ? 2 : 4) + unsure, per: (price / size) * 1000 })
  }
  rows.sort((a, b) => a.rank - b.rank || a.cost - b.cost || a.per - b.per)
  return rows.map(({ product, packs, cost, qty }) => ({ product, packs, cost, qty }))
}

const AT_ONCE = 3
/** Search answers of this visit, so that a second dish asks only for what is new. */
const known = new Map<string, Found[]>()

/** The best product for each need, or null when no nearby shop has one: one search per ingredient, a few at a time. */
export async function findProducts(api: CijeneApi, near: NearQuery & { id: string }, list: Need[], signal?: AbortSignal): Promise<{ need: Need; choice: Choice | null }[]> {
  const queue = [...list]
  const found = new Map<ItemId, Found[]>()
  const worker = async () => {
    for (let need = queue.shift(); need; need = queue.shift()) {
      const at = `${near.id}|${need.id}`
      let products = known.get(at)
      if (!products) {
        const { results, corrected } = await api.search(itemOf(need.id).q, { limit: 40, near }, signal)
        // Other words than ours were searched: whatever came back is something else.
        products = corrected ? [] : results.filter((p) => fits(need.id, p))
        known.set(at, products)
      }
      found.set(need.id, products)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker))
  return list.map((need) => ({ need, choice: choose(need, found.get(need.id) ?? [])[0] ?? null }))
}

/**
 * The list with the chosen products on it. Any similar product will do for a dish, so a product
 * joins a similar one that is on the list already. left = how many did not fit on the list.
 */
export function addChoices(items: ListItem[], choices: Choice[]): { items: ListItem[]; left: number } {
  let left = 0
  for (const { product: p, qty } of choices) {
    const group = p.similar_group ?? null
    const twin = group ? items.find((i) => i.group === group && i.match === 'similar') : undefined
    const there = items.find((i) => i.key === p.key) ?? twin
    if (there) items = items.map((i) => (i === there ? normalizeListItem({ ...i, qty: i.qty + qty, done: false }) : i))
    else if (items.length >= MAX_BASKET_ITEMS) left++
    else items = addToList(items, { key: p.key, name: p.name, size: formatSize(p.quantity, p.unit), qty, group, match: group ? 'similar' : 'exact' })
  }
  return { items, left }
}

// ---------------------------------------------------------------------------
// The week
// ---------------------------------------------------------------------------

export const DAYS = ['Ponedjeljak', 'Utorak', 'Srijeda', 'Četvrtak', 'Petak', 'Subota', 'Nedjelja']

/** The saved week, repaired: seven days, without dishes this version does not know. */
export function planOf(settings: { plan?: PlanSetting } | undefined): PlanSetting {
  const saved = settings?.plan
  return {
    portions: clampPortions(saved?.portions ?? PORTIONS),
    days: DAYS.map((_, i) => (recipeById(saved?.days?.[i] ?? '') ? saved!.days[i] : null)),
  }
}

export const withDay = (plan: PlanSetting, day: number, recipe: string | null): PlanSetting => ({ ...plan, days: plan.days.map((d, i) => (i === day ? recipe : d)) })

export const dishesOf = (plan: PlanSetting): Dish[] => plan.days.flatMap((id) => (id ? [{ recipe: recipeById(id)!, portions: plan.portions }] : []))

/** Fills the empty days with dishes that are not in the week yet, meat never two days in a row where it can be helped. */
export function fillPlan(plan: PlanSetting, random = Math.random): PlanSetting {
  const left = RECIPES.filter((r) => !r.small && !plan.days.includes(r.id))
    .map((r) => ({ r, at: random() }))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.r)
  const days = [...plan.days]
  const meat = (i: number) => recipeById(days[i] ?? '')?.has === 'meso'
  days.forEach((d, i) => {
    if (d) return
    const pick = left.find((r) => r.has !== 'meso' || !(meat(i - 1) || meat(i + 1))) ?? left[0]
    left.splice(left.indexOf(pick), 1)
    days[i] = pick.id
  })
  return { ...plan, days }
}

/** 0 = Monday, as in DAYS. */
export const today = (now = new Date()) => (now.getDay() + 6) % 7
