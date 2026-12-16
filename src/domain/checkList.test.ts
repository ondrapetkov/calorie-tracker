import { describe, expect, it } from 'vitest'
import { addScan, checkNumbers, leftAfter, removeScan, type CheckEntry } from './checkList'

const entry = (barcode: string, weight = ''): CheckEntry<{ kcal: number }> => ({
  barcode,
  status: 'found',
  item: null,
  weight,
  weightFromPackage: weight !== '',
  scannedAt: 1,
})

describe('the check list', () => {
  it('adds new scans on top', () => {
    const list = addScan(addScan([], entry('a')), entry('b'))
    expect(list.map((e) => e.barcode)).toEqual(['b', 'a'])
  })

  it('moves a product scanned again to the top, with the fresh lookup but the weight the owner set', () => {
    const old = { ...entry('a', '75'), item: { kcal: 100 } }
    const list = addScan([entry('b'), old], { ...entry('a', '60'), item: { kcal: 120 }, scannedAt: 9 })
    expect(list.map((e) => e.barcode)).toEqual(['a', 'b'])
    expect(list[0]).toMatchObject({ weight: '75', item: { kcal: 120 }, scannedAt: 9 })
  })

  it('replaces a card whose lookup had failed', () => {
    const failed = { ...entry('a'), status: 'error' as const }
    const list = addScan([entry('b'), failed], entry('a', '60'))
    expect(list[0]).toMatchObject({ barcode: 'a', status: 'found', weight: '60' })
    expect(list).toHaveLength(2)
  })

  it('removes one card', () => {
    expect(removeScan([entry('b'), entry('a')], 'b').map((e) => e.barcode)).toEqual(['a'])
  })
})

describe('check numbers', () => {
  const bar = { kcal: 373, protein: 35, carbs: 30, fat: 14, fiber: null, sugar: null, salt: null }

  it('scales to the weight and works out protein per 100 kcal', () => {
    const n = checkNumbers(bar, 60)
    expect(n.macros.kcal).toBeCloseTo(223.8)
    expect(n.macros.protein).toBeCloseTo(21)
    expect(n.proteinPer100kcal).toBeCloseTo(9.38, 2)
  })

  it('has no ratio for something without calories', () => {
    expect(checkNumbers({ ...bar, kcal: 0 }, 100).proteinPer100kcal).toBeNull()
  })

  it('says what is left of today after this', () => {
    expect(leftAfter({ kcal: 2400, protein: 160 }, { kcal: 1180, protein: 92 }, { kcal: 224, protein: 21 })).toEqual({
      kcal: 996,
      protein: 47,
    })
    expect(leftAfter({ kcal: 2400, protein: 160 }, { kcal: 2300, protein: 170 }, { kcal: 105, protein: 2 }).kcal).toBe(-5)
  })
})
