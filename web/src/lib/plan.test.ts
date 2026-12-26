import { describe, expect, it } from 'vitest'
import { createMockApi } from '../api/mock/mockApi'
import { addChoices, choose, dishesOf, fillPlan, findProducts, fits, needs, packSize, planOf, withDay, type Found } from './plan'
import { amountText, itemOf, ITEMS, recipeById, RECIPES, type ItemId } from './recipes'

const p = (name: string, min_price: number, o: Partial<Found> = {}): Found => ({ key: 'p:' + name, name, quantity: null, unit: null, min_price, category: null, similar_group: null, ...o })
const near = { lat: 45.8131, lon: 15.9775, radius_km: 3 }

describe('the recipes', () => {
  it('are complete: every ingredient has an amount that can be bought, and no ingredient is left unused', () => {
    expect(new Set(RECIPES.map((r) => r.id)).size).toBe(RECIPES.length)
    const used = new Set(RECIPES.flatMap((r) => r.ingredients.map((i) => i[0])))
    expect((Object.keys(ITEMS) as ItemId[]).filter((id) => !used.has(id))).toEqual([])
    for (const r of RECIPES) {
      expect(new Set(r.ingredients.map((i) => i[0])).size, r.id).toBe(r.ingredients.length)
      for (const [id, amount] of r.ingredients) if (amount == null) expect(itemOf(id).home, `${r.id} ${id}`).toBe(true)
      expect(r.steps.length, r.id).toBeGreaterThan(2)
      expect(r.steps.join(' ') + r.about, r.id).not.toMatch(/[–—!]/)
    }
  })

  it('call themselves meatless only when they are', () => {
    const meat: ItemId[] = ['mljeveno', 'svinjetina', 'junetina', 'batak', 'prsa', 'kobasica']
    const fish: ItemId[] = ['tuna', 'oslic']
    for (const r of RECIPES) {
      const has = r.ingredients.some((i) => meat.includes(i[0])) ? 'meso' : r.ingredients.some((i) => fish.includes(i[0])) ? 'riba' : null
      expect(r.has, r.id).toBe(has)
    }
  })

  it('scale with the number of people', () => {
    const eggs = recipeById('palacinke')!.ingredients.find((i) => i[0] === 'jaja')!
    expect([1, 2, 4, 8].map((n) => amountText(eggs, n))).toEqual(['1 kom', '1 kom', '2 kom', '4 kom'])
    expect(amountText(['krumpir', 1000, 'g'], 6)).toBe('1,5 kg')
    expect(amountText(['ulje', 3, 'žlica'], 2)).toBe('1½ žlice')
    expect(amountText(['cesnjak', 2, 'režanj'], 8)).toBe('4 režnja')
    expect(amountText(['sol', null], 2)).toBe('po želji')
  })
})

describe('what to buy', () => {
  it('adds the same ingredient of several dishes up', () => {
    const list = needs([{ recipe: recipeById('spageti-sa-salsom')!, portions: 4 }, { recipe: recipeById('spageti-s-mesom')!, portions: 2 }])
    expect(list.find((n) => n.id === 'spageti')).toMatchObject({ amount: 600, text: '600 g' })
    expect(list.filter((n) => n.id === 'luk')).toHaveLength(1)
    expect(itemOf(list.at(-1)!.id).home).toBe(true) // what is usually at home comes last
  })

  it('knows the food from what only mentions it', () => {
    expect(fits('luk', p('Luk crveni 1 kg', 1))).toBe(true)
    expect(fits('luk', p('Bijeli luk 200 g', 1))).toBe(false)
    expect(fits('krumpir', p('Čips krumpir slani 150 g', 1))).toBe(false)
    expect(fits('jaja', p('Kinder jaja 3 kom', 1))).toBe(false)
    expect(fits('mlijeko', p('Mlijeko za tijelo 400 ml', 1))).toBe(false)
    expect(fits('mlijeko', p('Trajno mlijeko 1 l', 1, { category: 'cokolada' }))).toBe(false)
  })

  it('copes with the way shops write names', () => {
    const yes: [ItemId, string][] = [
      ['svinjetina', 'Svinjska lopatica bez kosti u komadu'], ['batak', 'ZABATAK PILEĆI SVJEŽI'], ['prsa', 'PILEĆI FILE OD PRSA MAP'], ['spageti', 'TJEST DANUBIUS 400 g ŠPAGETI'],
      ['jaja', 'JAJA SVJEŽA 10/1 PODNI UZGOJ RAZRED M'], ['kiselo', 'VRHNJE KISELO 180g 12%mm'], ['brasno', 'Brašno tip 550 glatko'], ['secer', 'BIJELI KRISTAL ŠEĆER 1KG'], ['ulje', 'ULJE SUNCOKRET 1L'],
      ['tuna', 'TUNA KOMADI U BILJNOM ULJU 185 G'], ['sjeckana', 'SJECKANA RAJČICA 400 g'], ['riza', 'RIŽA DUGO ZRNO PARBOILED 1 kg'],
    ]
    const no: [ItemId, string][] = [
      ['svinjetina', 'SJEČENA LOPATICA VAC 1/4'], ['svinjetina', 'VRTNA LOPATICA I GRABLJICE'], ['tjestenina', 'SET SVRDLA ZA DRVO 8/1'], ['secer', 'Želirni šećer 1:1 1kg'], ['riza', 'RIŽA SMEĐA 1kg'],
      ['kupus', 'KUPUS CRVENI RIBANI 1000 g'], ['luk', 'PL.POSUDA ZA LUK'], ['luk', 'ČIPS SIR I LUK 120g'], ['cesnjak', 'PREŠA ZA ČEŠNJAK 15.5 cm'], ['tikvica', 'SJEME TIKVICA DUGA ZELENA'], ['mrkva', 'GRAŠAK+MRKVA 400 g'],
    ]
    for (const [id, name] of yes) expect(fits(id, p(name, 1)), name).toBe(true)
    for (const [id, name] of no) expect(fits(id, p(name, 1)), name).toBe(false)
  })

  it('reads pack sizes and buys enough packs', () => {
    expect(packSize('tuna', p('Tuna u ulju 3x80 g', 3))).toBe(240)
    expect(packSize('jaja', p('Jaja M 10/1', 3))).toBe(10)
    const need = { id: 'tjestenina' as const, amount: 800, text: '' }
    const [best] = choose(need, [p('Penne 500 g', 1.2, { quantity: '500', unit: 'g' }), p('Fusilli 400 g', 0.9, { quantity: '400', unit: 'g' }), p('Penne nema 500 g', 0)])
    expect(best).toMatchObject({ packs: 2, qty: 2, cost: 1.8 })
    expect(best.product.name).toBe('Fusilli 400 g')
  })

  it('takes a pack rather than a whole weighed kilo when little is needed', () => {
    const all = [p('Češnjak', 6, { unit: 'kg', per_kg: true }), p('Češnjak 200 g', 1.5, { quantity: '200', unit: 'g' })]
    expect(choose({ id: 'cesnjak', amount: 10, text: '' }, all)[0].product.name).toBe('Češnjak 200 g')
    expect(choose({ id: 'krumpir', amount: 1200, text: '' }, [p('Krumpir', 1, { unit: 'kg', per_kg: true })])[0]).toMatchObject({ packs: 0, qty: 1 })
  })

  it('prefers what other shops have too over one chain\'s own item, and plain pasta over wholegrain', () => {
    const own = p('Krumpir rinf', 0.5, { unit: 'kg', per_kg: true, category: 'povrce', chains: ['a'] })
    const shared = p('Krumpir', 0.6, { unit: 'kg', per_kg: true, category: 'povrce', chains: ['a'], similar_group: 'g1' })
    expect(choose({ id: 'krumpir', amount: 2000, text: '' }, [own, shared])[0].product.name).toBe('Krumpir')
    expect(choose({ id: 'krumpir', amount: 2000, text: '' }, [own])[0].product.name).toBe('Krumpir rinf')
    expect(fits('spageti', p('Integralni špageti 500 g', 1))).toBe(false)
  })

  it('finds products once, and joins a similar one on the list', async () => {
    const api = createMockApi({ delayMs: 0 })
    let searches = 0
    const counted = { ...api, search: ((...a) => (searches++, api.search(...a))) as typeof api.search }
    const list = needs([{ recipe: recipeById('przene-snite')!, portions: 4 }])
    const found = await findProducts(counted, { ...near, id: 'test' }, list)
    await findProducts(counted, { ...near, id: 'test' }, list)
    expect(searches).toBe(list.length)
    const name = (id: ItemId) => found.find((f) => f.need.id === id)!.choice?.product.name
    expect(name('mlijeko')).toMatch(/mlijeko 2,8%/)
    expect(name('jaja')).toMatch(/jaja|Jaja/)
    const { items } = addChoices([], found.flatMap((f) => f.choice ?? []))
    expect(items.find((i) => i.group === 'g:1')).toMatchObject({ match: 'similar', qty: 1 })
    const milk = { ...items.find((i) => i.group === 'g:1')!, key: 'p:127', name: 'K Plus' }
    const again = addChoices([milk], found.flatMap((f) => f.choice ?? [])).items
    expect(again.filter((i) => i.group === 'g:1')).toEqual([expect.objectContaining({ key: 'p:127', qty: 2 })])
  })

  it('says how many did not fit on a full list', () => {
    const full = Array.from({ length: 50 }, (_, i) => ({ key: `p:${i}`, name: 'x', size: null, qty: 1, match: 'exact' as const, group: null, addedAt: '' }))
    expect(addChoices(full, [{ product: p('Luk', 1), packs: 1, qty: 1, cost: 1 }])).toEqual({ items: full, left: 1 })
  })
})

describe('the week', () => {
  it('repairs what was saved and drops dishes it does not know', () => {
    expect(planOf(undefined)).toEqual({ portions: 4, days: Array(7).fill(null) })
    expect(planOf({ plan: { portions: 99, days: ['sataras', 'nema-ga'] } })).toEqual({ portions: 8, days: ['sataras', null, null, null, null, null, null] })
  })

  it('fills only the empty days, each with another dish and never breakfast', () => {
    const plan = withDay(planOf(undefined), 2, 'cobanac')
    const full = fillPlan(plan, () => 0.5)
    expect(full.days[2]).toBe('cobanac')
    expect(new Set(full.days).size).toBe(7)
    expect(dishesOf(full).some((d) => d.recipe.small)).toBe(false)
    expect(recipeById(full.days[1]!)!.has).not.toBe('meso')
    expect(plan.days[0]).toBeNull()
  })
})
