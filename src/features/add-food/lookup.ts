import { lookupBarcode } from '../../api/openFoodFacts'
import { repo } from '../../db/repo'
import type { Item } from './draft'

export type ItemLookup = { status: 'found'; item: Item } | { status: 'not-found' } | { status: 'error'; message: string }

/** A barcode's product: a saved food first (instant, works offline), else Open Food Facts. */
export async function lookupItem(code: string): Promise<ItemLookup> {
  const saved = await repo.findFoodByExternalId(code)
  if (saved) return { status: 'found', item: saved }
  const res = await lookupBarcode(code)
  if (res.status === 'found') return { status: 'found', item: res.draft }
  return res
}
