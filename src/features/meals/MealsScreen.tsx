import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button, Sheet, inputCls } from '../../components/ui'
import { repo, type MealDetail } from '../../db/repo'
import { lastEatenText, localDate } from '../../domain/dates'
import type { Food } from '../../db/schema'
import { EditFoodSheet } from '../foods/EditFoodSheet'
import { SLOTS, SLOT_LABELS, defaultSlot } from '../../domain/nutrition'
import { matchesQuery } from '../../domain/search'
import { EMPTY_FILTER, isFilterActive, matchesTagFilter, type TagFilter } from '../../domain/tagFilter'
import { TagFilterBar } from '../tags/TagFilterBar'
import { tagLabels, useVocabulary } from '../tags/useVocabulary'
import { SlotBadge } from '../tags/SlotChip'
import { formatNumber } from '../../domain/numbers'
import { MealEditor } from './MealEditor'
import { MealServingsForm } from './MealServingsForm'

export function MealsScreen() {
  const loadedMeals = useLiveQuery(() => repo.listMeals(), [])
  const meals: MealDetail[] = loadedMeals ?? []
  const [creating, setCreating] = useState(false)
  const [viewing, setViewing] = useState<string | null>(null)
  const [editing, setEditing] = useState<MealDetail | null>(null)
  /** An ingredient's food opened from the meal's details. */
  const [openFood, setOpenFood] = useState<Food | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<TagFilter>(EMPTY_FILTER)
  const vocab = useVocabulary()

  const trimmed = query.trim()
  const shown = meals.filter(
    (m) => (!trimmed || matchesQuery(m.meal.name, trimmed)) && matchesTagFilter({ slots: m.slots, tagIds: m.tagIds }, filter),
  )
  const filtering = !!trimmed || isFilterActive(filter)

  // Always read the current version so the sheet reflects edits made while it is open.
  const viewed = meals.find((m) => m.meal.id === viewing) ?? null

  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 pb-8 pt-[calc(env(safe-area-inset-top)+1rem)]">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Meals</h1>
        <Button onClick={() => setCreating(true)}>New meal</Button>
      </div>
      {message && <p className="text-sm text-accent">{message}</p>}

      {loadedMeals === undefined ? null : meals.length === 0 ? (
        <p className="text-sm text-muted">
          No meals yet. A meal is a recipe you eat often, for example chicken with rice. Build it once from ingredients
          and log it in one tap.
        </p>
      ) : (
        <div>
          <div className="mb-3 space-y-3">
            <input
              className={inputCls}
              type="search"
              placeholder="Search meals…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {vocab && (
              <TagFilterBar
                vocab={vocab}
                filter={filter}
                onChange={setFilter}
                showSlots
                resultCount={shown.length}
                noun={['meal', 'meals']}
              />
            )}
          </div>
          {filtering && shown.length === 0 && (
            <p className="py-2 text-sm text-muted">
              {isFilterActive(filter) ? 'No meals match these filters.' : 'No meal matches.'}
            </p>
          )}
          {shown.map((m) => {
            // In day order (as the filter chips), not the order they were ticked in.
            const slotNames = SLOTS.filter((s) => m.slots.includes(s)).map((s) => SLOT_LABELS[s])
            const ingredients = tagLabels(vocab, m.tagIds)
            return (
            <button
              key={m.meal.id}
              type="button"
              onClick={() => setViewing(m.meal.id)}
              className="flex w-full items-center gap-3 border-b border-line py-3 text-left active:bg-surface-2"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{m.meal.name}</div>
                {slotNames.length > 0 && (
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs" aria-label={`Meal type: ${slotNames.join(', ')}`}>
                    <span aria-hidden="true">🕐</span>
                    {slotNames.map((n) => (
                      <SlotBadge key={n} label={n} />
                    ))}
                  </div>
                )}
                {ingredients.length > 0 && (
                  <div className="mt-0.5 truncate text-xs text-muted" aria-label={`Ingredients: ${ingredients.map((t) => t.name).join(', ')}`}>
                    {ingredients.map((t) => `${t.icon} ${t.name}`).join(' · ')}
                  </div>
                )}
                <div className="truncate text-xs text-muted">
                  {m.items.length} ingredient{m.items.length === 1 ? '' : 's'} · {m.meal.servings}{' '}
                  {m.meal.servings === 1 ? 'serving' : 'servings'}
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-medium">{formatNumber(m.perServing.kcal)} kcal</div>
                <div className="text-xs text-muted">per serving</div>
              </div>
            </button>
            )
          })}
        </div>
      )}

      {creating && (
        <MealEditor
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false)
            setMessage('Meal saved.')
          }}
        />
      )}
      {editing && (
        <MealEditor
          detail={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            setMessage('Meal updated.')
          }}
        />
      )}
      {viewed && !editing && (
        <Sheet title={viewed.meal.name} onClose={() => setViewing(null)}>
          <div className="space-y-4">
            <p className="text-sm text-muted">
              <span aria-hidden="true">🕐 </span>
              {lastEatenText(viewed.lastEatenDate)}
            </p>
            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Ingredients</h3>
              {viewed.items.map((i) => {
                const food = i.food
                const amount = (
                  <span className="shrink-0 text-muted">
                    {formatNumber(i.grams)} {food?.basis ?? 'g'}
                  </span>
                )
                // A deleted food keeps its place in the meal (its values still count) but can't be opened.
                if (!food || food.deletedAt !== null) {
                  return (
                    <div key={i.id} className="flex justify-between border-b border-line py-2 text-sm">
                      <span className="truncate pr-2 text-muted">{food ? `${food.name} (deleted)` : '(deleted food)'}</span>
                      {amount}
                    </div>
                  )
                }
                const icons = tagLabels(vocab, food.tagIds ?? []).map((t) => t.icon)
                return (
                  <button
                    key={i.id}
                    type="button"
                    onClick={() => setOpenFood(food)}
                    className="flex w-full items-center gap-2 border-b border-line py-2 text-left text-sm active:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {food.name}
                      {icons.length > 0 && <span className="ml-1.5">{[...new Set(icons)].join('')}</span>}
                    </span>
                    {amount}
                    <span aria-hidden="true" className="text-muted">
                      ›
                    </span>
                  </button>
                )
              })}
              {viewed.meal.note && <p className="mt-2 whitespace-pre-line break-words text-sm text-muted">{viewed.meal.note}</p>}
            </div>
            <p className="text-sm text-muted">
              Makes {viewed.meal.servings} {viewed.meal.servings === 1 ? 'serving' : 'servings'} · {formatNumber(viewed.perServing.kcal)}{' '}
              kcal each · {formatNumber(viewed.total.kcal)} kcal in total
            </p>
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Log to today</h3>
              <MealServingsForm
                perServing={viewed.perServing}
                initialSlot={defaultSlot(new Date().getHours())}
                submitLabel="Add to diary"
                onSubmit={async (servings, slot) => {
                  await repo.logMeal({ mealId: viewed.meal.id, servings, date: localDate(), slot })
                  setViewing(null)
                  setMessage(`Added ${viewed.meal.name} to today.`)
                }}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={() => setEditing(viewed)}>Edit</Button>
              <Button
                variant="danger"
                onClick={async () => {
                  await repo.deleteMeal(viewed.meal.id)
                  setViewing(null)
                  setMessage('Meal deleted. Past diary entries keep their values.')
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </Sheet>
      )}
      {/* After the meal's sheet, so it opens on top of it. */}
      {openFood && <EditFoodSheet food={openFood} onClose={() => setOpenFood(null)} />}
    </div>
  )
}
