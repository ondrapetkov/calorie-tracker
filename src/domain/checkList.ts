import { scaleMacros, type Macros } from './nutrition'

/**
 * One scanned product in the Check list. `item` is what the lookup found (a saved food or an Open
 * Food Facts product); `weight` is the weight box's text, so a half-typed value survives.
 */
export interface CheckEntry<T = unknown> {
  barcode: string
  status: 'found' | 'not-found' | 'error'
  item: T | null
  weight: string
  /** The weight came from the package (shown as "package weight"). */
  weightFromPackage: boolean
  scannedAt: number
}

/**
 * Put a scan on top of the list. A product already in it moves to the top with what the lookup just
 * found, keeping the weight the owner set; a card whose lookup had failed or found nothing is replaced.
 */
export function addScan<T>(list: CheckEntry<T>[], scan: CheckEntry<T>): CheckEntry<T>[] {
  const existing = list.find((e) => e.barcode === scan.barcode)
  const rest = list.filter((e) => e.barcode !== scan.barcode)
  const keepWeight = existing?.status === 'found' && scan.status === 'found'
  const next = keepWeight ? { ...scan, weight: existing.weight, weightFromPackage: existing.weightFromPackage } : scan
  return [next, ...rest]
}

export function removeScan<T>(list: CheckEntry<T>[], barcode: string): CheckEntry<T>[] {
  return list.filter((e) => e.barcode !== barcode)
}

/** Nutrition for `grams` of a product, and its grams of protein per 100 kcal (null without calories). */
export function checkNumbers(per100: Macros, grams: number): { macros: Macros; proteinPer100kcal: number | null } {
  return {
    macros: scaleMacros(per100, grams),
    proteinPer100kcal: per100.kcal > 0 ? (per100.protein / per100.kcal) * 100 : null,
  }
}

/** What is left of today's kcal and protein targets after what's eaten and this product (negative: over). */
export function leftAfter(
  targets: { kcal: number; protein: number },
  eaten: { kcal: number; protein: number },
  product: { kcal: number; protein: number },
): { kcal: number; protein: number } {
  return {
    kcal: Math.round(targets.kcal - eaten.kcal - product.kcal),
    protein: Math.round(targets.protein - eaten.protein - product.protein),
  }
}
