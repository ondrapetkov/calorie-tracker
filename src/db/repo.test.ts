import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { AppDB } from './schema'
import { createRepo, TagNameTakenError, type FoodInput } from './repo'
import { liveTagIds } from '../domain/tags'
import { sumMacros } from '../domain/nutrition'
import { plateMacros, type LoggedMealItem } from '../domain/loggedMeal'
import type { AiEstimate } from '../domain/aiEstimate'

const oats: FoodInput = {
  source: 'custom',
  externalId: null,
  name: 'Ovesné vločky',
  brand: null,
  basis: 'g',
  per100: { kcal: 370, protein: 13, carbs: 60, fat: 7, fiber: 10, sugar: 1, salt: null },
  defaultServingG: null,
  defaultServingLabel: null,
}

let db: AppDB
let repo: ReturnType<typeof createRepo>

beforeEach(async () => {
  db = new AppDB(`test-${Math.random()}`)
  repo = createRepo(db)
})

describe('foods', () => {
  it('searches by name without diacritics and by every word', async () => {
    await repo.saveFood(oats)
    await repo.saveFood({ ...oats, name: 'Mléko', brand: 'Madeta', externalId: '1' })
    expect((await repo.searchFoods('ovesne')).map((f) => f.name)).toEqual(['Ovesné vločky'])
    expect((await repo.searchFoods('mleko madeta')).length).toBe(1)
    expect((await repo.searchFoods('mleko banana')).length).toBe(0)
  })

  it('finds a food by barcode and ignores deleted ones', async () => {
    const f = await repo.saveFood({ ...oats, externalId: '8076800195057' })
    expect((await repo.findFoodByExternalId('8076800195057'))?.id).toBe(f.id)
    await repo.deleteFood(f.id)
    expect(await repo.findFoodByExternalId('8076800195057')).toBeUndefined()
  })

  it('marks rows dirty on every write', async () => {
    const f = await repo.saveFood(oats)
    await db.foods.update(f.id, { dirty: 0 })
    await repo.updateFood(f.id, { ...oats, name: 'Oats' })
    expect((await db.foods.get(f.id))?.dirty).toBe(1)
  })
})

describe('log entries', () => {
  it('snapshots macros, labels the entry and records food usage', async () => {
    const food = await repo.saveFood({ ...oats, brand: 'Emco' })
    const entry = await repo.logFood({ food, grams: 50, date: '2026-10-08', slot: 'breakfast' })
    expect(entry.kcal).toBeCloseTo(185)
    expect(entry.label).toBe('Ovesné vločky · Emco')
    const stored = await db.foods.get(food.id)
    expect(stored?.useCount).toBe(1)
    expect(stored?.lastUsedAt).not.toBeNull()
    expect((await repo.recentFoods()).map((f) => f.id)).toEqual([food.id])
  })

  it('returns only live entries for a date, in logging order', async () => {
    const food = await repo.saveFood(oats)
    const a = await repo.logFood({ food, grams: 50, date: '2026-10-08', slot: 'breakfast' })
    const b = await repo.logFood({ food, grams: 80, date: '2026-10-08', slot: 'lunch' })
    await repo.logFood({ food, grams: 10, date: '2026-10-09', slot: 'lunch' })
    await repo.deleteEntry(a.id)
    expect((await repo.entriesForDate('2026-10-08')).map((e) => e.id)).toEqual([b.id])
    await repo.restoreEntry(a.id)
    expect((await repo.entriesForDate('2026-10-08')).length).toBe(2)
  })

  it('rescales the snapshot when the amount changes, even if the food changed or is gone', async () => {
    const food = await repo.saveFood(oats)
    const entry = await repo.logFood({ food, grams: 50, date: '2026-10-08', slot: 'breakfast' })
    await repo.updateFood(food.id, { ...oats, per100: { ...oats.per100, kcal: 999 } })
    await repo.deleteFood(food.id)
    await repo.updateEntry(entry.id, { grams: 100, slot: 'snack' })
    const [updated] = await repo.entriesForDate('2026-10-08')
    expect(updated.kcal).toBeCloseTo(370)
    expect(updated.slot).toBe('snack')
    expect(updated.grams).toBe(100)
    expect(sumMacros([updated]).kcal).toBeCloseTo(370)
  })

  it('exports every table including soft-deleted rows', async () => {
    const food = await repo.saveFood(oats)
    await repo.deleteFood(food.id)
    const dump = await repo.exportAll()
    expect(dump.tables.foods.length).toBe(1)
    expect(dump.tables.foods[0].deletedAt).not.toBeNull()
  })
})

describe('meals', () => {
  async function setup() {
    const chicken = await repo.saveFood({
      ...oats,
      name: 'Kuřecí prsa',
      per100: { kcal: 120, protein: 22.5, carbs: 0, fat: 2.6, fiber: 0, sugar: 0, salt: 0.12 },
    })
    const rice = await repo.saveFood({
      ...oats,
      name: 'Rýže',
      per100: { kcal: 365, protein: 7.1, carbs: 80, fat: 0.7, fiber: 1.3, sugar: 0.1, salt: null },
    })
    const mealId = await repo.saveMeal({
      name: 'Kuře s rýží',
      servings: 2,
      note: null,
      items: [
        { foodId: chicken.id, grams: 300 },
        { foodId: rice.id, grams: 200 },
      ],
    })
    return { chicken, rice, mealId }
  }

  it('saves a meal and computes totals and per-serving values', async () => {
    const { mealId } = await setup()
    const d = (await repo.getMeal(mealId))!
    expect(d.items.map((i) => i.food?.name)).toEqual(['Kuřecí prsa', 'Rýže'])
    expect(d.total.kcal).toBeCloseTo(360 + 730)
    expect(d.perServing.kcal).toBeCloseTo((360 + 730) / 2)
  })

  it('keeps ingredient identity on edit, removes dropped ones and adds new ones', async () => {
    const { chicken, rice, mealId } = await setup()
    const before = (await repo.getMeal(mealId))!
    const chickenRow = before.items[0]
    await repo.saveMeal(
      {
        name: 'Kuře s rýží',
        servings: 3,
        note: 'Meal prep',
        items: [
          { id: chickenRow.id, foodId: chicken.id, grams: 450 },
          { foodId: rice.id, grams: 50 },
        ],
      },
      mealId,
    )
    const after = (await repo.getMeal(mealId))!
    expect(after.meal.servings).toBe(3)
    expect(after.meal.note).toBe('Meal prep')
    expect(after.items.length).toBe(2)
    expect(after.items[0].id).toBe(chickenRow.id)
    expect(after.items[0].grams).toBe(450)
    // the rice row was removed (soft-deleted), not duplicated
    expect(await db.mealItems.where('mealId').equals(mealId).count()).toBe(3)
    expect(after.items.some((i) => i.id === before.items[1].id)).toBe(false)
  })

  it('logs a meal as one entry with a snapshot of its plate', async () => {
    const { mealId, chicken, rice } = await setup()
    const entry = await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    expect(entry.mealId).toBe(mealId)
    expect(entry.foodId).toBeNull()
    expect(entry.label).toBe('Kuře s rýží')
    expect(entry.kcal).toBeCloseTo(545)
    expect(entry.recipeServings).toBe(2)
    const d = (await repo.getMeal(mealId))!
    expect(entry.items!.map(({ id: _id, ...r }) => r)).toEqual([
      { mealItemId: d.items[0].id, foodId: chicken.id, name: 'Kuřecí prsa', basis: 'g', per100: chicken.per100, grams: 150 },
      { mealItemId: d.items[1].id, foodId: rice.id, name: 'Rýže', basis: 'g', per100: rice.per100, grams: 100 },
    ])
    expect(entry.kcal).toBeCloseTo(plateMacros(entry.items!).kcal)
  })

  const plateWith = (plate: LoggedMealItem[], foodId: string, grams: number) =>
    plate.map((r) => (r.foodId === foodId ? { ...r, grams } : r))

  it('edits only this entry by default', async () => {
    const { mealId, rice } = await setup()
    const entry = await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    const other = await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    const mealBefore = await repo.getMeal(mealId)
    const { plate } = (await repo.mealEntryPlate(entry.id))!
    await repo.updateMealEntry(entry.id, { slot: 'lunch', plate: plateWith(plate, rice.id, 150) })
    const updated = (await db.logEntries.get(entry.id))!
    expect(updated.kcal).toBeCloseTo(180 + 547.5)
    expect(updated.carbs).toBeCloseTo(120)
    expect(updated.slot).toBe('lunch')
    expect(updated.plateEdited).toBe(true)
    expect(updated.items!.find((r) => r.foodId === rice.id)!.grams).toBe(150)
    expect(updated.servings).toBe(1)
    expect(await repo.getMeal(mealId)).toEqual(mealBefore)
    expect(await db.logEntries.get(other.id)).toEqual(other)
  })

  it('carries plate edits over to the saved meal, scaled up, without duplicating on later edits', async () => {
    const { mealId, rice, chicken } = await setup()
    const oil = await repo.saveFood({ ...oats, name: 'Olej', per100: { ...oats.per100, kcal: 884 } })
    const entry = await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    const p1 = (await repo.mealEntryPlate(entry.id))!.plate
    const added: LoggedMealItem = {
      id: crypto.randomUUID(), mealItemId: null, foodId: oil.id, name: 'Olej', basis: 'g', per100: oil.per100, grams: 5,
    }
    await repo.updateMealEntry(entry.id, {
      slot: 'dinner', plate: [...plateWith(p1, rice.id, 150), added], updateSavedMeal: true,
    })
    const grams = async () => (await repo.getMeal(mealId))!.items.map((i) => [i.foodId, i.grams])
    expect(await grams()).toEqual([[chicken.id, 300], [rice.id, 300], [oil.id, 10]])

    // Second edit: same plate (nothing new), then a change to the row added in edit 1.
    const p2 = (await repo.mealEntryPlate(entry.id))!.plate
    await repo.updateMealEntry(entry.id, { slot: 'dinner', plate: p2, updateSavedMeal: true })
    expect(await grams()).toEqual([[chicken.id, 300], [rice.id, 300], [oil.id, 10]])
    await repo.updateMealEntry(entry.id, { slot: 'dinner', plate: plateWith(p2, oil.id, 8), updateSavedMeal: true })
    expect(await grams()).toEqual([[chicken.id, 300], [rice.id, 300], [oil.id, 16]])
    expect((await repo.getMeal(mealId))!.meal.servings).toBe(2)
  })

  it('rebuilds the plate of an old entry and keeps its totals on a slot-only edit', async () => {
    const { mealId, chicken, rice } = await setup()
    const entry = await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    await db.logEntries.update(entry.id, { items: undefined, recipeServings: undefined })
    const d = (await repo.getMeal(mealId))!
    await repo.saveMeal(
      { name: d.meal.name, servings: 4, note: null, items: d.items.map((i) => ({ id: i.id, foodId: i.foodId, grams: i.grams })) },
      mealId,
    )
    const p = (await repo.mealEntryPlate(entry.id))!
    expect(p.rebuilt).toBe(true)
    expect(p.recipeServings).toBe(4)
    expect(p.savedMealExists).toBe(true)
    expect(p.plate.map((r) => [r.foodId, r.grams])).toEqual([[chicken.id, 75], [rice.id, 50]])
    expect(p.differsFromStored).toBe(true)

    await repo.updateMealEntry(entry.id, { slot: 'lunch' })
    const updated = (await db.logEntries.get(entry.id))!
    expect(updated.kcal).toBe(entry.kcal)
    expect(updated.slot).toBe('lunch')
    expect(updated.items).toBeUndefined()
  })

  it('carries a plate edit of an old entry over to the saved meal without losing ingredients', async () => {
    const { mealId, chicken, rice } = await setup()
    const entry = await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    await db.logEntries.update(entry.id, { items: undefined, recipeServings: undefined })
    const { plate } = (await repo.mealEntryPlate(entry.id))!
    await repo.updateMealEntry(entry.id, { slot: 'dinner', plate: plateWith(plate, rice.id, 150), updateSavedMeal: true })
    expect((await repo.getMeal(mealId))!.items.map((i) => [i.foodId, i.grams])).toEqual([
      [chicken.id, 300],
      [rice.id, 300],
    ])
    const updated = (await db.logEntries.get(entry.id))!
    expect(updated.recipeServings).toBe(2)
    expect(updated.items!.map((r) => r.grams)).toEqual([150, 150])
  })

  it('treats an unchanged rebuilt plate of an old entry as a slot-only edit', async () => {
    const { mealId } = await setup()
    const entry = await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    await db.logEntries.update(entry.id, { items: undefined, recipeServings: undefined })
    const { plate } = (await repo.mealEntryPlate(entry.id))!
    await repo.updateMealEntry(entry.id, { slot: 'lunch', plate, updateSavedMeal: true })
    const updated = (await db.logEntries.get(entry.id))!
    expect(updated.items).toBeUndefined()
    expect(updated.plateEdited).toBeUndefined()
    expect(updated.slot).toBe('lunch')
  })

  it('does not flag an old entry whose saved meal is unchanged', async () => {
    const { mealId } = await setup()
    const entry = await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    await db.logEntries.update(entry.id, { items: undefined, recipeServings: undefined })
    const p = (await repo.mealEntryPlate(entry.id))!
    expect(p.rebuilt).toBe(true)
    expect(p.differsFromStored).toBe(false)
  })

  it('edits only the entry when the saved meal was deleted', async () => {
    const { mealId, rice } = await setup()
    const entry = await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    const old = await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    await db.logEntries.update(old.id, { items: undefined, recipeServings: undefined })
    await repo.deleteMeal(mealId)

    const p = (await repo.mealEntryPlate(entry.id))!
    expect(p.savedMealExists).toBe(false)
    expect(p.rebuilt).toBe(false)
    await repo.updateMealEntry(entry.id, { slot: 'dinner', plate: plateWith(p.plate, rice.id, 150), updateSavedMeal: true })
    expect((await db.logEntries.get(entry.id))!.kcal).toBeCloseTo(180 + 547.5)
    expect(await db.mealItems.where('mealId').equals(mealId).filter((i) => i.deletedAt === null).count()).toBe(0)

    expect(await repo.mealEntryPlate(old.id)).toBeNull()
  })

  it('keeps logged entries when the meal is deleted, and hides the meal', async () => {
    const { mealId } = await setup()
    await repo.logMeal({ mealId, servings: 1, date: '2026-10-08', slot: 'dinner' })
    await repo.deleteMeal(mealId)
    expect(await repo.getMeal(mealId)).toBeUndefined()
    expect((await repo.listMeals()).length).toBe(0)
    expect((await repo.entriesForDate('2026-10-08')).length).toBe(1)
  })

  it('knows the last diary day each meal was eaten on', async () => {
    const { mealId } = await setup()
    const other = await repo.saveMeal({ name: 'Nikdy', servings: 1, note: null, items: [] })
    await repo.logMeal({ mealId, servings: 1, date: '2026-12-10', slot: 'lunch' })
    // Logged later, but to an earlier day: the later day still counts.
    await repo.logMeal({ mealId, servings: 1, date: '2026-12-08', slot: 'lunch' })
    const meals = await repo.listMeals()
    expect(meals.find((m) => m.meal.id === mealId)!.lastEatenDate).toBe('2026-12-10')
    expect(meals.find((m) => m.meal.id === other)!.lastEatenDate).toBeNull()
  })

  it('lists the most recently logged meal first', async () => {
    const { chicken, mealId } = await setup()
    const other = await repo.saveMeal({ name: 'Omeleta', servings: 1, note: null, items: [{ foodId: chicken.id, grams: 100 }] })
    expect((await repo.listMeals())[0].meal.name).toBe('Kuře s rýží') // alphabetical when never logged
    await repo.logMeal({ mealId: other, servings: 1, date: '2026-10-08', slot: 'lunch' })
    expect((await repo.listMeals())[0].meal.id).toBe(other)
    expect(mealId).not.toBe(other)
  })
})

describe('save as meal', () => {
  async function logged() {
    const chicken = await repo.saveFood({ ...oats, name: 'Kuřecí prsa', per100: { ...oats.per100, kcal: 120 } })
    const rice = await repo.saveFood({ ...oats, name: 'Rýže', per100: { ...oats.per100, kcal: 365 } })
    const a = await repo.logFood({ food: chicken, grams: 150, date: '2026-11-16', slot: 'dinner' })
    const logB = await repo.logFood({ food: rice, grams: 100, date: '2026-11-16', slot: 'dinner' })
    // Logged a millisecond apart at most: give them distinct times so their order is certain.
    await db.logEntries.update(logB.id, { loggedAt: a.loggedAt + 1 })
    const b = { ...logB, loggedAt: a.loggedAt + 1 }
    return { chicken, rice, a, b }
  }

  it("replaces a slot's foods with one meal entry and keeps the totals", async () => {
    const { chicken, rice, a, b } = await logged()
    await repo.updateFood(chicken.id, { ...chicken, per100: { ...chicken.per100, kcal: 999 } })
    const { mealId, entry } = await repo.saveEntriesAsMeal({ entryIds: [b.id, a.id], name: '  Večeře ' })

    const day = await repo.entriesForDate('2026-11-16')
    expect(day).toHaveLength(1)
    expect(day[0].id).toBe(entry.id)
    expect(entry).toMatchObject({ mealId, foodId: null, servings: 1, recipeServings: 1, slot: 'dinner', label: 'Večeře' })
    expect(entry.kcal).toBeCloseTo(a.kcal + b.kcal)
    expect(entry.loggedAt).toBe(a.loggedAt)

    const meal = (await repo.getMeal(mealId))!
    expect(meal.meal).toMatchObject({ name: 'Večeře', servings: 1 })
    expect(meal.slots).toEqual(['dinner'])
    expect(meal.items.map((i) => [i.foodId, i.grams])).toEqual([
      [chicken.id, 150],
      [rice.id, 100],
    ])
    expect(entry.items!.map((r) => r.mealItemId)).toEqual(meal.items.map((i) => i.id))
  })

  it("the saved meal's plate can be edited and carried over", async () => {
    const { rice, a, b } = await logged()
    const { mealId, entry } = await repo.saveEntriesAsMeal({ entryIds: [a.id, b.id], name: 'Večeře' })
    const plate = entry.items!.map((r) => (r.foodId === rice.id ? { ...r, grams: 200 } : r))
    await repo.updateMealEntry(entry.id, { slot: 'dinner', plate, updateSavedMeal: true })
    const meal = (await repo.getMeal(mealId))!
    expect(meal.items).toHaveLength(2)
    expect(meal.items.find((i) => i.foodId === rice.id)!.grams).toBe(200)
  })

  it('refuses entries from different slots, meal entries and deleted foods, writing nothing', async () => {
    const { chicken, a, b } = await logged()
    const lunch = await repo.logFood({ food: chicken, grams: 50, date: '2026-11-16', slot: 'lunch' })
    const { mealId } = await repo.saveEntriesAsMeal({ entryIds: [lunch.id], name: 'Oběd' })
    const mealEntry = (await repo.entriesForDate('2026-11-16')).find((e) => e.mealId === mealId)!
    const mealsBefore = await db.meals.count()
    const liveBefore = (await repo.entriesForDate('2026-11-16')).length

    await expect(repo.saveEntriesAsMeal({ entryIds: [a.id, mealEntry.id], name: 'X' })).rejects.toThrow()
    await expect(repo.saveEntriesAsMeal({ entryIds: [a.id, b.id], name: '   ' })).rejects.toThrow()
    const other = await repo.logFood({ food: chicken, grams: 50, date: '2026-11-16', slot: 'snack' })
    await expect(repo.saveEntriesAsMeal({ entryIds: [a.id, other.id], name: 'X' })).rejects.toThrow()
    await repo.deleteFood(chicken.id)
    await expect(repo.saveEntriesAsMeal({ entryIds: [a.id, b.id], name: 'X' })).rejects.toThrow()

    expect(await db.meals.count()).toBe(mealsBefore)
    expect(await db.mealItems.where('mealId').notEqual(mealId).count()).toBe(0)
    expect((await repo.entriesForDate('2026-11-16')).length).toBe(liveBefore + 1)
  })

  it('lists only live food ids', async () => {
    const { chicken, rice } = await logged()
    await repo.deleteFood(rice.id)
    expect(await repo.liveFoodIds([chicken.id, rice.id, 'missing'])).toEqual(new Set([chicken.id]))
  })
})

describe('servings', () => {
  const slice = { grams: 25, label: '1 slice' }
  const breadInput: FoodInput = { ...oats, name: 'Chléb', per100: { ...oats.per100, kcal: 250 }, defaultServingG: 25, defaultServingLabel: '1 slice' }

  it('stores the serving a food was logged with, and changes or clears it on edit', async () => {
    const bread = await repo.saveFood(breadInput)
    const e = await repo.logFood({ food: bread, grams: 100, date: '2026-11-17', slot: 'dinner', serving: slice })
    expect(e.serving).toEqual(slice)
    await repo.updateEntry(e.id, { grams: 150, slot: 'dinner', serving: slice })
    let after = (await db.logEntries.get(e.id))!
    expect(after.serving).toEqual(slice)
    expect(after.kcal).toBeCloseTo(375)
    await repo.updateEntry(e.id, { grams: 150, slot: 'dinner' })
    expect((await db.logEntries.get(e.id))!.serving).toEqual(slice)
    await repo.updateEntry(e.id, { grams: 150, slot: 'dinner', serving: null })
    after = (await db.logEntries.get(e.id))!
    expect(after.serving).toBeUndefined()
    expect('serving' in after).toBe(false)
  })

  it('keeps ingredient servings and carries them onto a logged plate', async () => {
    const bread = await repo.saveFood(breadInput)
    const mealId = await repo.saveMeal({ name: 'Chlebíčky', servings: 2, note: null, items: [{ foodId: bread.id, grams: 100, serving: slice }] })
    expect((await repo.getMeal(mealId))!.items[0].serving).toEqual(slice)
    const entry = await repo.logMeal({ mealId, servings: 1, date: '2026-11-17', slot: 'dinner' })
    expect(entry.items![0]).toMatchObject({ grams: 50, serving: slice })
  })

  it('removes an ingredient serving when the meal is saved without it', async () => {
    const bread = await repo.saveFood(breadInput)
    const mealId = await repo.saveMeal({ name: 'M', servings: 1, note: null, items: [{ foodId: bread.id, grams: 100, serving: slice }] })
    const id = (await repo.getMeal(mealId))!.items[0].id
    await repo.saveMeal({ name: 'M', servings: 1, note: null, items: [{ id, foodId: bread.id, grams: 100, serving: null }] }, mealId)
    expect((await repo.getMeal(mealId))!.items[0].serving).toBeUndefined()
  })

  it('carries servings through save as meal', async () => {
    const bread = await repo.saveFood(breadInput)
    const butter = await repo.saveFood({ ...oats, name: 'Máslo' })
    const a = await repo.logFood({ food: bread, grams: 100, date: '2026-11-17', slot: 'dinner', serving: slice })
    const b = await repo.logFood({ food: butter, grams: 10, date: '2026-11-17', slot: 'dinner' })
    const { mealId, entry } = await repo.saveEntriesAsMeal({ entryIds: [a.id, b.id], name: 'Chléb s máslem' })
    expect(entry.items!.map((r) => r.serving)).toEqual([slice, undefined])
    expect((await repo.getMeal(mealId))!.items.map((i) => i.serving)).toEqual([slice, undefined])
  })

  it("updates a saved ingredient's serving when only the plate row's mode changed", async () => {
    const bread = await repo.saveFood(breadInput)
    const mealId = await repo.saveMeal({ name: 'M', servings: 1, note: null, items: [{ foodId: bread.id, grams: 100 }] })
    const entry = await repo.logMeal({ mealId, servings: 1, date: '2026-11-17', slot: 'dinner' })
    const plate = entry.items!.map((r) => ({ ...r, serving: slice }))
    await repo.updateMealEntry(entry.id, { slot: 'dinner', plate, updateSavedMeal: true })
    const meal = (await repo.getMeal(mealId))!
    expect(meal.items[0]).toMatchObject({ grams: 100, serving: slice })
    expect((await db.logEntries.get(entry.id))!.items![0].serving).toEqual(slice)
  })
})

describe('AI estimates', () => {
  const kebab: AiEstimate = {
    name: 'Kebab v tortille',
    grams: 450,
    totals: { kcal: 890, protein: 48, carbs: 82, sugar: 6, fat: 39, fiber: 5, salt: 4.2 },
  }

  it('logs an AI estimate without a food', async () => {
    const e = await repo.logEstimate({ estimate: kebab, grams: 450, date: '2026-11-21', slot: 'dinner', saveAsFood: false })
    expect(e).toMatchObject({ foodId: null, mealId: null, estimate: 'ai', label: 'Kebab v tortille', grams: 450, unit: 'g', kcal: 890, slot: 'dinner' })
    expect(await repo.entriesForDate('2026-11-21')).toHaveLength(1)
    expect(await repo.allFoods()).toEqual([])
    expect(await repo.recentFoods()).toEqual([])
  })

  it('scales the estimate to an edited amount', async () => {
    const e = await repo.logEstimate({ estimate: kebab, grams: 225, date: '2026-11-21', slot: 'dinner', saveAsFood: false })
    expect(e.kcal).toBeCloseTo(445)
    expect(e.protein).toBeCloseTo(24)
  })

  it('saves a food from the estimate when asked', async () => {
    const e = await repo.logEstimate({ estimate: kebab, grams: 450, date: '2026-11-21', slot: 'dinner', saveAsFood: true })
    const [food] = await repo.allFoods()
    expect(food).toMatchObject({ name: 'Kebab v tortille', source: 'custom', basis: 'g', defaultServingG: 450, defaultServingLabel: '1 portion' })
    expect(food.per100.kcal).toBeCloseTo(197.8, 1)
    expect(e.foodId).toBe(food.id)
    expect(e.estimate).toBe('ai')
    expect(e.kcal).toBeCloseTo(890)
    expect((await db.logEntries.get(e.id))!.estimate).toBe('ai')
  })

  it('rescales a food-less estimate on edit', async () => {
    const e = await repo.logEstimate({ estimate: kebab, grams: 450, date: '2026-11-21', slot: 'dinner', saveAsFood: false })
    await repo.updateEntry(e.id, { grams: 900, slot: 'dinner' })
    expect((await db.logEntries.get(e.id))!.kcal).toBeCloseTo(1780)
  })
})

describe('profile and weight', () => {
  const profile = {
    sex: 'male' as const,
    birthDate: '1996-05-20',
    heightCm: 180,
    activityFactor: 1.55,
    goal: 'cut' as const,
    calorieOffset: -400,
    proteinPerKg: 2,
    fatPerKg: 0.9,
    waterGoalMl: 2500,
    waterPresets: [{ label: 'Shaker', ml: 250 }],
  }

  it('keeps a single profile row and updates it in place', async () => {
    expect(await repo.getProfile()).toBeUndefined()
    await repo.saveProfile(profile)
    await repo.saveProfile({ ...profile, heightCm: 182 })
    expect((await repo.getProfile())?.heightCm).toBe(182)
    expect(await db.profile.count()).toBe(1)
  })

  it('records one weight per day and finds the latest', async () => {
    await repo.setWeight('2026-10-07', 87.4)
    await repo.setWeight('2026-10-08', 87)
    await repo.setWeight('2026-10-08', 86.8)
    expect(await db.weightEntries.count()).toBe(2)
    expect((await repo.latestWeight())?.kg).toBe(86.8)
    expect((await repo.latestWeight())?.date).toBe('2026-10-08')
  })
})

describe('weight history', () => {
  it('lists live weigh-ins oldest first and supports delete and restore', async () => {
    await repo.setWeight('2026-10-08', 86.8)
    await repo.setWeight('2026-10-06', 87.4)
    await repo.setWeight('2026-10-07', 87.1)
    expect((await repo.weightEntries()).map((w) => w.date)).toEqual(['2026-10-06', '2026-10-07', '2026-10-08'])
    const middle = (await repo.weightEntries())[1]
    await repo.deleteWeight(middle.id)
    expect((await repo.weightEntries()).map((w) => w.date)).toEqual(['2026-10-06', '2026-10-08'])
    await repo.restoreWeight(middle.id)
    expect((await repo.weightEntries()).length).toBe(3)
  })

  it('lets a deleted day be logged again without resurrecting the old entry', async () => {
    await repo.setWeight('2026-10-08', 87)
    await repo.deleteWeight((await repo.weightEntries())[0].id)
    await repo.setWeight('2026-10-08', 86.5)
    const live = await repo.weightEntries()
    expect(live.length).toBe(1)
    expect(live[0].kg).toBe(86.5)
  })
})

describe('water', () => {
  it('adds entries, totals per day and ignores deleted ones', async () => {
    await repo.addWater('2026-10-08', 250)
    const big = await repo.addWater('2026-10-08', 900)
    await repo.addWater('2026-10-07', 1100)
    expect((await repo.waterEntriesForDate('2026-10-08')).map((w) => w.ml)).toEqual([250, 900])
    expect(await repo.waterTotals(['2026-10-06', '2026-10-07', '2026-10-08'])).toEqual({
      '2026-10-06': 0,
      '2026-10-07': 1100,
      '2026-10-08': 1150,
    })
    await repo.deleteWater(big.id)
    expect((await repo.waterTotals(['2026-10-08']))['2026-10-08']).toBe(250)
    await repo.restoreWater(big.id)
    expect((await repo.waterTotals(['2026-10-08']))['2026-10-08']).toBe(1150)
  })

  it('uses defaults until a profile exists, then stores settings on the profile', async () => {
    const defaults = await repo.getWaterSettings()
    expect(defaults.goalMl).toBe(2500)
    expect(defaults.presets.map((p) => p.ml)).toEqual([250, 900, 1100])
    expect(await repo.saveWaterSettings({ goalMl: 3000, presets: [{ label: 'Cup', ml: 300 }] })).toBe(false)
    await repo.saveProfile({
      sex: 'male',
      birthDate: '1996-05-20',
      heightCm: 180,
      activityFactor: 1.55,
      goal: 'cut',
      calorieOffset: -400,
      proteinPerKg: 2,
      fatPerKg: 0.9,
      waterGoalMl: 2500,
      waterPresets: defaults.presets,
    })
    expect(await repo.saveWaterSettings({ goalMl: 3000, presets: [{ label: 'Cup', ml: 300 }] })).toBe(true)
    expect(await repo.getWaterSettings()).toEqual({ goalMl: 3000, presets: [{ label: 'Cup', ml: 300 }] })
  })
})

describe('date ranges', () => {
  it('finds entries between two dates, inclusive, ignoring deleted ones', async () => {
    const food = await repo.saveFood(oats)
    await repo.logFood({ food, grams: 50, date: '2026-10-01', slot: 'breakfast' })
    await repo.logFood({ food, grams: 50, date: '2026-10-05', slot: 'lunch' })
    const gone = await repo.logFood({ food, grams: 50, date: '2026-10-05', slot: 'dinner' })
    await repo.logFood({ food, grams: 50, date: '2026-10-09', slot: 'snack' })
    await repo.deleteEntry(gone.id)
    expect((await repo.entriesInRange('2026-10-01', '2026-10-05')).length).toBe(2)
    expect([...(await repo.datesWithEntries('2026-10-02', '2026-10-31'))].sort()).toEqual(['2026-10-05', '2026-10-09'])
    expect((await repo.datesWithEntries('2026-11-01', '2026-11-30')).size).toBe(0)
  })
})

describe('tags', () => {
  const now = () => ({ updatedAt: Date.now(), deletedAt: null, dirty: 1 as const })

  it('saves and reads food tags; foods without the field read as untagged', async () => {
    const rice = await repo.saveFood({ ...oats, name: 'Basmati', tagIds: ['rice'] })
    const raw = { ...oats, id: 'raw-1', ...now(), lastUsedAt: null, useCount: 0 }
    await db.foods.add(raw)
    expect((await repo.foodsWithTag('rice')).map((f) => f.id)).toEqual([rice.id])
    expect(liveTagIds(await repo.vocabulary(), (await db.foods.get('raw-1'))!.tagIds)).toEqual([])
  })

  it('lists foods with a tag, most used first', async () => {
    const a = await repo.saveFood({ ...oats, name: 'A rice', tagIds: ['rice'] })
    const b = await repo.saveFood({ ...oats, name: 'B rice', tagIds: ['rice'] })
    await repo.logFood({ food: b, grams: 100, date: '2026-11-03', slot: 'lunch' })
    expect((await repo.foodsWithTag('rice')).map((f) => f.id)).toEqual([b.id, a.id])
  })

  it("a meal follows its ingredients' tags, including tags added to a food later", async () => {
    const a = await repo.saveFood({ ...oats, name: 'Chicken', tagIds: ['chicken'] })
    const b = await repo.saveFood({ ...oats, name: 'Paprika', tagIds: [] })
    const id = await repo.saveMeal({
      name: 'Bowl',
      servings: 1,
      note: null,
      items: [
        { foodId: a.id, grams: 100 },
        { foodId: b.id, grams: 50 },
      ],
      slots: ['lunch'],
      addedTagIds: ['rice'],
      removedTagIds: [],
    })
    let m = (await repo.getMeal(id))!
    expect(m.tagIds).toEqual(['chicken', 'rice'])
    expect(m.slots).toEqual(['lunch'])
    await repo.updateFood(b.id, { ...oats, name: 'Paprika', tagIds: ['peppers'] })
    m = (await repo.getMeal(id))!
    expect(m.tagIds).toEqual(['chicken', 'rice', 'peppers'])
  })

  it('hand-removed tags stay off', async () => {
    const a = await repo.saveFood({ ...oats, tagIds: ['chicken'] })
    const id = await repo.saveMeal({
      name: 'Bowl',
      servings: 1,
      note: null,
      items: [{ foodId: a.id, grams: 100 }],
      removedTagIds: ['chicken'],
    })
    expect((await repo.getMeal(id))!.tagIds).toEqual([])
  })

  it('keeps stored meal tags when an update leaves them out', async () => {
    const id = await repo.saveMeal({ name: 'Bowl', servings: 1, note: null, items: [], addedTagIds: ['rice'], slots: ['dinner'] })
    await repo.saveMeal({ name: 'Bowl 2', servings: 1, note: null, items: [] }, id)
    const m = (await repo.getMeal(id))!
    expect(m.tagIds).toEqual(['rice'])
    expect(m.slots).toEqual(['dinner'])
  })

  it('ignores an ingredient whose food was deleted from the database', async () => {
    const a = await repo.saveFood({ ...oats, tagIds: ['chicken'] })
    const id = await repo.saveMeal({ name: 'Bowl', servings: 1, note: null, items: [{ foodId: a.id, grams: 100 }] })
    await db.foods.delete(a.id)
    const m = await repo.getMeal(id)
    expect(m).toBeDefined()
    expect(m!.tagIds).toEqual([])
  })

  it('reads a meal stored before tags existed', async () => {
    await db.meals.add({ id: 'old', name: 'Old', servings: 1, note: null, ...now() })
    const m = (await repo.getMeal('old'))!
    expect(m.slots).toEqual([])
    expect(m.tagIds).toEqual([])
  })

  it('creates, renames and deletes a custom tag; meals and foods follow without being rewritten', async () => {
    const tag = await repo.createTag('Kimchi', 'extras')
    const food = await repo.saveFood({ ...oats, tagIds: [tag.id] })
    const id = await repo.saveMeal({ name: 'Bowl', servings: 1, note: null, items: [{ foodId: food.id, grams: 100 }] })
    const before = (await db.foods.get(food.id))!.updatedAt
    await repo.renameTag(tag.id, 'Kimči')
    expect((await repo.vocabulary()).byId.get(tag.id)!.name).toBe('Kimči')
    expect((await db.foods.get(food.id))!.updatedAt).toBe(before)
    expect((await repo.getMeal(id))!.tagIds).toEqual([tag.id])
    await repo.deleteTag(tag.id)
    expect((await repo.getMeal(id))!.tagIds).toEqual([])
    expect(await repo.foodsWithTag(tag.id)).toEqual([])
  })

  it('refuses duplicate tag and group names', async () => {
    const tag = await repo.createTag('Kimchi', 'extras')
    await expect(repo.createTag('  kimchi ', 'extras')).rejects.toMatchObject({ existingId: tag.id })
    await expect(repo.createTag('  kimchi ', 'extras')).rejects.toBeInstanceOf(TagNameTakenError)
    await expect(repo.renameTag(tag.id, 'CHICKEN')).rejects.toMatchObject({ existingId: 'chicken' })
    await expect(repo.createTagGroup('meat')).rejects.toBeInstanceOf(TagNameTakenError)
    await expect(repo.renameTag('chicken', 'X')).rejects.toThrow()
    await expect(repo.deleteTag('chicken')).rejects.toThrow()
    await expect(repo.createTag('   ', 'extras')).rejects.toThrow()
  })

  it('deleting a group moves its tags', async () => {
    const g = await repo.createTagGroup('Fermented')
    const tag = await repo.createTag('Kimchi', g.id)
    await repo.deleteTagGroup(g.id, 'dairy')
    const v = await repo.vocabulary()
    expect(v.byId.get(tag.id)!.groupId).toBe('dairy')
    expect(v.groups.some((x) => x.id === g.id)).toBe(false)
  })

  it('gives new groups increasing sort orders', async () => {
    const g1 = await repo.createTagGroup('One')
    const g2 = await repo.createTagGroup('Two')
    expect(g2.sortOrder).toBeGreaterThan(g1.sortOrder)
    await repo.renameTagGroup(g1.id, 'Uno')
    expect((await repo.vocabulary()).groups.find((x) => x.id === g1.id)!.name).toBe('Uno')
    await expect(repo.renameTagGroup(g2.id, 'uno')).rejects.toBeInstanceOf(TagNameTakenError)
  })

  it('exports tags and groups', async () => {
    await repo.createTag('Kimchi', 'extras')
    await repo.createTagGroup('Fermented')
    const dump = await repo.exportAll()
    expect(dump.tables.tags).toHaveLength(1)
    expect(dump.tables.tagGroups).toHaveLength(1)
  })
})

describe('choosing a food for a tag', () => {
  it('lists a basic food saved before tags existed under its bundled tag', async () => {
    const old = { ...oats, id: 'old-rice', source: 'generic' as const, externalId: 'generic:rice-white-cooked', name: 'Rýže bílá, vařená', updatedAt: 1, deletedAt: null, dirty: 0 as const, lastUsedAt: null, useCount: 3 }
    await db.foods.add(old)
    expect((await repo.foodsWithTag('rice')).map((f) => f.id)).toEqual(['old-rice'])
    // An explicit choice wins: a basic food whose tags were set (even to none) is not second-guessed.
    await db.foods.update('old-rice', { tagIds: [] })
    expect(await repo.foodsWithTag('rice')).toEqual([])
  })

  it('tags a food picked for a Choose row, once', async () => {
    const basmati = await repo.saveFood({ ...oats, name: 'Rýže basmati' })
    await repo.addTagToFood(basmati.id, 'rice')
    await repo.addTagToFood(basmati.id, 'rice')
    expect((await db.foods.get(basmati.id))!.tagIds).toEqual(['rice'])
    const old = { ...oats, id: 'old-pepper', source: 'generic' as const, externalId: 'generic:pepper-red', updatedAt: 1, deletedAt: null, dirty: 0 as const, lastUsedAt: null, useCount: 0 }
    await db.foods.add(old)
    await repo.addTagToFood('old-pepper', 'sauce')
    expect((await db.foods.get('old-pepper'))!.tagIds).toEqual(['peppers', 'sauce'])
    expect((await db.foods.get(basmati.id))!.dirty).toBe(1)
  })
})
