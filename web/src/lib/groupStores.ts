import type { Store } from '../api/types'

export interface StoreGroup<T> {
  /** The nearest store of the group: the rows come in ranked order, nearest first at equal price. */
  first: T
  others: T[]
}

/**
 * Chains have the same price in nearly every shop, so a list of 128 shops says the same thing over
 * and over. Rows with the same chain and the same `same(row)` become one, in the order they came.
 */
export function groupStores<T extends { store: Store }>(rows: T[], same: (row: T) => string): StoreGroup<T>[] {
  const groups = new Map<string, StoreGroup<T>>()
  for (const row of rows) {
    const k = `${row.store.chain}|${same(row)}`
    const g = groups.get(k)
    if (g) g.others.push(row)
    else groups.set(k, { first: row, others: [] })
  }
  return [...groups.values()]
}
