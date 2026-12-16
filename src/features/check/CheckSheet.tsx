import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { hasCoreNutrients } from '../../api/openFoodFacts'
import { Button, Sheet, inputCls } from '../../components/ui'
import { repo } from '../../db/repo'
import { addScan, removeScan, type CheckEntry } from '../../domain/checkList'
import { localDate } from '../../domain/dates'
import { SLOT_LABELS, defaultSlot, sumMacros, type Slot } from '../../domain/nutrition'
import { draftToInput, isFood, type Item } from '../add-food/draft'
import { lookupItem } from '../add-food/lookup'
import { Scanner } from '../add-food/Scanner'
import { useTargets } from '../targets/useTargets'
import { CheckCard } from './CheckCard'
import { SlotDialog } from './SlotDialog'

const STORE_KEY = 'check.list'

function readList(): CheckEntry<Item>[] {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    return raw ? (JSON.parse(raw) as CheckEntry<Item>[]) : []
  } catch {
    return []
  }
}

function writeList(list: CheckEntry<Item>[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list))
  } catch {
    /* storage unavailable: the list just won't outlive this screen */
  }
}

/** The weight a scan starts with: a draft's package weight, or a saved food's serving size. */
function startingWeight(item: Item): number | null {
  return isFood(item) ? item.defaultServingG : (item.packageG ?? null)
}

/** Scan products one after another and see what each gives, against what's left of today. Nothing is saved. */
export function CheckSheet({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<CheckEntry<Item>[]>(readList)
  const [openCode, setOpenCode] = useState<string | null>(() => readList()[0]?.barcode ?? null)
  const [busy, setBusy] = useState<string | null>(null)
  const [manual, setManual] = useState('')
  const [adding, setAdding] = useState<{ entry: CheckEntry<Item>; grams: number } | null>(null)
  /** Cards added to the diary in this visit, by barcode: the slot they went to. */
  const [added, setAdded] = useState<Record<string, Slot>>({})
  const [addErrors, setAddErrors] = useState<Record<string, string>>({})

  const today = localDate()
  const { targets } = useTargets()
  const entries = useLiveQuery(() => repo.entriesForDate(today), [today], [])
  const eaten = sumMacros(entries)

  useEffect(() => writeList(list), [list])

  const scan = async (code: string) => {
    setBusy(code)
    const res = await lookupItem(code)
    setBusy(null)
    const base = { barcode: code, scannedAt: Date.now(), weight: '', weightFromPackage: false }
    const scanned: CheckEntry<Item> =
      res.status === 'found'
        ? (() => {
            const w = startingWeight(res.item)
            return { ...base, status: 'found', item: res.item, weight: w ? String(w) : '', weightFromPackage: w !== null }
          })()
        : { ...base, status: res.status, item: null }
    setList((all) => addScan(all, scanned))
    setOpenCode(code)
  }

  const submitManual = (e: React.FormEvent) => {
    e.preventDefault()
    const code = manual.trim()
    if (/^\d{8,14}$/.test(code)) {
      setManual('')
      void scan(code)
    }
  }

  const addToDiary = async (entry: CheckEntry<Item>, grams: number, slot: Slot) => {
    const item = entry.item!
    try {
      // The saved food as it is now (the card's copy may be old), else the product saved as a food.
      let food = await repo.findFoodByExternalId(entry.barcode)
      if (!food && !isFood(item)) food = await repo.saveFood(draftToInput(item))
      if (!food) throw new Error('This food was deleted. Scan it again.')
      await repo.logFood({ food, grams, date: today, slot })
      setAdded((a) => ({ ...a, [entry.barcode]: slot }))
      setAddErrors(({ [entry.barcode]: _gone, ...rest }) => rest)
    } catch (e) {
      setAddErrors((all) => ({ ...all, [entry.barcode]: e instanceof Error ? e.message : "Couldn't add it." }))
    }
  }

  return (
    <Sheet title="Check" onClose={onClose}>
      <div className="space-y-4">
        <Scanner continuous compact onDetected={(code) => void scan(code)} />
        <form onSubmit={submitManual} className="flex gap-2">
          <input
            className={inputCls}
            inputMode="numeric"
            placeholder="Or type the barcode digits"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
          <Button type="submit" className="whitespace-nowrap">
            Look up
          </Button>
        </form>
        {busy && <p className="text-sm text-muted">Looking up {busy}…</p>}

        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-accent">Scanned ({list.length})</h3>
            {list.length > 0 && (
              <button
                type="button"
                className="text-sm text-accent"
                onClick={() => {
                  setList([])
                  setAdded({})
                }}
              >
                Clear all
              </button>
            )}
          </div>
          {list.length === 0 && <p className="text-sm text-muted">Scan a product to see what it gives you.</p>}
          {list.map((entry) => (
            <CheckCard
              key={entry.barcode}
              entry={entry}
              open={entry.barcode === openCode}
              complete={entry.item ? isFood(entry.item) || hasCoreNutrients(entry.item.per100) : false}
              targets={targets ? { kcal: targets.kcal, protein: targets.protein } : null}
              eaten={{ kcal: eaten.kcal, protein: eaten.protein }}
              addedTo={added[entry.barcode] ? SLOT_LABELS[added[entry.barcode]] : null}
              addError={addErrors[entry.barcode] ?? null}
              onOpen={() => setOpenCode(entry.barcode)}
              onWeight={(weight) =>
                setList((all) =>
                  all.map((e) => (e.barcode === entry.barcode ? { ...e, weight, weightFromPackage: false } : e)),
                )
              }
              onRemove={() => setList((all) => removeScan(all, entry.barcode))}
              onRetry={() => void scan(entry.barcode)}
              onAdd={(grams) => setAdding({ entry, grams })}
            />
          ))}
        </section>
      </div>
      {adding && (
        <SlotDialog
          initial={defaultSlot(new Date().getHours())}
          onPick={(slot) => {
            const { entry, grams } = adding
            setAdding(null)
            if (slot) void addToDiary(entry, grams, slot)
          }}
        />
      )}
    </Sheet>
  )
}
