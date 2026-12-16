import { describe, expect, it } from 'vitest'
import { hasCoreNutrients, packageWeight, parseNutriments, productToDraft } from './openFoodFacts'

describe('parseNutriments', () => {
  it('reads per-100 values and accepts numeric strings', () => {
    const p = parseNutriments({
      'energy-kcal_100g': 360,
      proteins_100g: '13',
      carbohydrates_100g: 70.2,
      fat_100g: 2,
      fiber_100g: 3,
    })
    expect(p).toMatchObject({ kcal: 360, protein: 13, carbs: 70.2, fat: 2, fiber: 3, sugar: null, salt: null })
  })

  it('falls back to kJ when kcal is missing', () => {
    expect(parseNutriments({ 'energy-kj_100g': 1506 }).kcal).toBeCloseTo(359.9, 0)
  })

  it('ignores junk values', () => {
    expect(parseNutriments({ proteins_100g: 'n/a', fat_100g: NaN }).protein).toBeNull()
  })
})

describe('productToDraft', () => {
  it('prefers the Czech name, takes the first brand and detects liquids', () => {
    const d = productToDraft({
      code: '123',
      product_name: 'Milk',
      product_name_cs: 'Mléko',
      brands: 'Madeta, Other',
      quantity: '1 l',
      serving_quantity: '250',
      serving_size: '250 ml',
      nutriments: { 'energy-kcal_100g': 47 },
    })
    expect(d).toMatchObject({
      externalId: '123',
      name: 'Mléko',
      brand: 'Madeta',
      basis: 'ml',
      defaultServingG: 250,
      defaultServingLabel: '250 ml',
    })
  })

  it('guesses tags from the product categories', () => {
    expect(productToDraft({ code: '1', product_name: 'Basmati', categories_tags: ['en:rices'] })!.tagIds).toEqual(['rice'])
    expect(productToDraft({ code: '1', product_name: 'Basmati' })!.tagIds).toEqual([])
    expect(productToDraft({ code: '1', product_name: 'Basmati', categories_tags: 'en:rices' })!.tagIds).toEqual([])
  })

  it('skips products without a name', () => {
    expect(productToDraft({ code: '1', nutriments: {} })).toBeNull()
  })

  it('does not treat gram quantities as liquids', () => {
    expect(productToDraft({ code: '1', product_name: 'Pasta', quantity: '500 g' })?.basis).toBe('g')
  })
})

describe('hasCoreNutrients', () => {
  it('requires kcal, protein, carbs and fat', () => {
    const base = { kcal: 1, protein: 1, carbs: 1, fat: 1, fiber: null, sugar: null, salt: null }
    expect(hasCoreNutrients(base)).toBe(true)
    expect(hasCoreNutrients({ ...base, fat: null })).toBe(false)
  })
})

describe('package weight', () => {
  it('reads the package quantity in g or ml', () => {
    expect(packageWeight('60 g', null)).toBe(60)
    expect(packageWeight('1 kg', null)).toBe(1000)
    expect(packageWeight('0,5 l', null)).toBe(500)
    expect(packageWeight('330 ml', null)).toBe(330)
    expect(packageWeight('1.5L', null)).toBe(1500)
    expect(packageWeight('25 cl', null)).toBe(250)
  })

  it('takes one piece of a multipack', () => {
    expect(packageWeight('4 x 25 g', 100)).toBe(25)
    expect(packageWeight('6×330 ml', null)).toBe(330)
    expect(packageWeight('100 g (4 x 25 g)', 100)).toBe(25)
    expect(packageWeight('20 x 25 g = 500 g', null)).toBe(25)
  })

  it('reads a dot as a thousands separator in grams, not in kilograms', () => {
    expect(packageWeight('1.000 g', null)).toBe(1000)
    expect(packageWeight('1.500 kg', null)).toBe(1500)
    expect(packageWeight('1.5 kg', null)).toBe(1500)
  })

  it('falls back to the numeric quantity, and is null when unknown', () => {
    expect(packageWeight('1 bar', 45)).toBe(45)
    expect(packageWeight(null, '45')).toBe(45)
    expect(packageWeight('1 bar', null)).toBeNull()
    expect(packageWeight(null, 0)).toBeNull()
  })

  it('is part of a product draft', () => {
    const d = productToDraft({ product_name: 'Bar', quantity: '60 g', nutriments: {} })
    expect(d!.packageG).toBe(60)
  })
})
