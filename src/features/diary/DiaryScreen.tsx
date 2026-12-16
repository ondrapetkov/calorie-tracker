import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Button, Card } from '../../components/ui'
import { useToast } from '../../components/Toast'
import { repo } from '../../db/repo'
import type { LogEntry } from '../../db/schema'
import { addDays, dayLabel, localDate } from '../../domain/dates'
import { SLOTS, SLOT_LABELS, defaultSlot, sumMacros, type Slot } from '../../domain/nutrition'
import { formatNumber } from '../../domain/numbers'
import { canSaveSlotAsMeal } from '../../domain/loggedMeal'
import { formatCount, servingCount, type Serving } from '../../domain/servings'
import { AddFoodFlow } from '../add-food/AddFoodFlow'
import { WaterCard } from '../body/WaterCard'
import { useTargets } from '../targets/useTargets'
import { DayTotals } from './DayTotals'
import { CalendarSheet } from './CalendarSheet'
import { EditEntrySheet } from './EditEntrySheet'
import { SaveAsMealSheet } from './SaveAsMealSheet'
import { CheckSheet } from '../check/CheckSheet'

export function DiaryScreen({ onOpenTargets }: { onOpenTargets: () => void }) {
  const [date, setDate] = useState(localDate)
  const [adding, setAdding] = useState<Slot | null>(null)
  const [editing, setEditing] = useState<LogEntry | null>(null)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const [savingSlot, setSavingSlot] = useState<LogEntry[] | null>(null)
  const [showToast, toastNode] = useToast({ raised: true })

  // Undefined while the first query runs, so we do not flash an empty day ("0 kcal") on every tab switch.
  const loadedEntries = useLiveQuery(() => repo.entriesForDate(date), [date])
  const { targets, loading: targetsLoading } = useTargets()
  const loading = loadedEntries === undefined || targetsLoading
  const entries = loadedEntries ?? []
  const totals = sumMacros(entries)
  const foodIds = [...new Set(entries.flatMap((e) => (e.foodId ? [e.foodId] : [])))]
  // Foods deleted since they were logged can't go into a saved meal.
  const liveFoodIds = useLiveQuery(() => repo.liveFoodIds(foodIds), [foodIds.join()], new Set<string>())
  const savedAsMeal = (name: string) => showToast(`Saved as meal ${name}`)

  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 pb-40 pt-[calc(env(safe-area-inset-top)+1rem)]">
      <div className="flex items-center justify-between">
        <Button variant="ghost" className="px-3" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">
          ‹
        </Button>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-lg font-semibold active:bg-surface-2"
          aria-haspopup="dialog"
          aria-label={`${dayLabel(date)}, open calendar`}
          onClick={() => setCalendarOpen(true)}
        >
          {dayLabel(date)}
          <svg viewBox="0 0 24 24" className="h-4 w-4 text-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        <Button variant="ghost" className="px-3" onClick={() => setDate(addDays(date, 1))} aria-label="Next day">
          ›
        </Button>
      </div>

      {date !== localDate() && (
        <div className="-mt-2 text-center">
          <Button variant="ghost" className="px-3 py-1 text-sm" onClick={() => setDate(localDate())}>
            Back to today
          </Button>
        </div>
      )}

      {loading ? (
        <div className="h-48 animate-pulse rounded-xl bg-surface-2" aria-label="Loading" />
      ) : (
        <DayTotals totals={totals} targets={targets} onSetupTargets={onOpenTargets} />
      )}

      {!loading && <WaterCard date={date} onChange={showToast} />}

      {!loading && SLOTS.map((slot) => {
        const rows = entries.filter((e) => e.slot === slot)
        const kcal = rows.reduce((sum, e) => sum + e.kcal, 0)
        return (
          <Card key={slot}>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">{SLOT_LABELS[slot]}</h3>
              <div className="flex items-center gap-2">
                {rows.length > 0 && <span className="text-sm text-muted">{formatNumber(kcal)} kcal</span>}
                <Button variant="ghost" className="px-2 py-1 text-sm" onClick={() => setAdding(slot)}>
                  + Add
                </Button>
              </div>
            </div>
            {rows.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => setEditing(e)}
                className="mt-2 flex w-full items-center gap-3 border-t border-line pt-2 text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate">{e.label}</div>
                  <div className="text-xs text-muted">
                    {e.mealId !== null
                      ? `${formatNumber(e.servings ?? 1, 2).replace(/\.?0+$/, '')} × meal${e.plateEdited ? ' · edited' : ''}`
                      : `${e.estimate === 'ai' ? '✨ AI estimate · ' : ''}${e.serving ? `${servingsText(e.grams ?? 0, e.serving)} · ` : ''}${formatNumber(e.grams ?? 0, 0)} ${e.unit}`}{' '}
                    · P {formatNumber(e.protein, 1)} · C {formatNumber(e.carbs, 1)} · F{' '}
                    {formatNumber(e.fat, 1)}
                  </div>
                </div>
                <div className="text-sm font-medium">{formatNumber(e.kcal)}</div>
              </button>
            ))}
            {canSaveSlotAsMeal(rows, liveFoodIds) && (
              <div className="mt-2 border-t border-line pt-2 text-center">
                <Button variant="ghost" className="px-3 py-1 text-sm" onClick={() => setSavingSlot(rows.filter((r) => r.foodId !== null))}>
                  Save as meal
                </Button>
              </div>
            )}
          </Card>
        )
      })}

      {/* One stack, so the two buttons keep their spacing; !m-0 undoes the screen's space-y margin. */}
      <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] right-4 z-20 !m-0 flex flex-col items-center gap-2.5">
        <button
          type="button"
          aria-label="Check foods"
          onClick={() => setChecking(true)}
          className="grid h-11 w-11 place-items-center rounded-full border-[1.5px] border-accent bg-surface-2 text-accent shadow-lg active:bg-surface"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M8 8v8M11 8v8M14 8v8M16.5 8v8" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="Add food"
          onClick={() => setAdding(defaultSlot(new Date().getHours()))}
          className="h-14 w-14 rounded-full bg-accent text-3xl leading-none text-on-accent shadow-lg active:bg-accent-dim"
        >
          +
        </button>
      </div>

      {toastNode}

      {calendarOpen && (
        <CalendarSheet
          selected={date}
          onSelect={(d) => {
            setDate(d)
            setCalendarOpen(false)
          }}
          onClose={() => setCalendarOpen(false)}
        />
      )}
      {adding && (
        <AddFoodFlow
          mode={{ kind: 'log', date, slot: adding, onLogged: (message) => showToast(message) }}
          onClose={() => setAdding(null)}
        />
      )}
      {editing && (
        <EditEntrySheet
          entry={editing}
          onClose={() => setEditing(null)}
          onDeleted={(entry) =>
            showToast('Entry deleted', () => void repo.restoreEntry(entry.id))
          }
          onSavedAsMeal={savedAsMeal}
        />
      )}
      {checking && <CheckSheet onClose={() => setChecking(false)} />}
      {savingSlot && (
        <SaveAsMealSheet
          entries={savingSlot}
          initialName=""
          onClose={() => setSavingSlot(null)}
          onSaved={(name) => {
            setSavingSlot(null)
            savedAsMeal(name)
          }}
        />
      )}
    </div>
  )
}

/** "4 servings", "1 serving". */
function servingsText(grams: number, serving: Serving): string {
  const n = formatCount(servingCount(grams, serving))
  return `${n} ${n === '1' ? 'serving' : 'servings'}`
}
