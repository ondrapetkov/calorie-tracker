import { useId } from 'react'
import { Button, inputCls } from '../../components/ui'
import { checkNumbers, leftAfter, type CheckEntry } from '../../domain/checkList'
import { formatNumber, parseNumber } from '../../domain/numbers'
import type { Macros } from '../../domain/nutrition'
import { isFood, type Item } from '../add-food/draft'

interface Props {
  entry: CheckEntry<Item>
  open: boolean
  /** The product has calories, protein, carbs and fat, so it can be weighed up and added. */
  complete: boolean
  targets: { kcal: number; protein: number } | null
  eaten: { kcal: number; protein: number }
  /** The slot's name once it was added to the diary in this visit. */
  addedTo: string | null
  /** Why adding to the diary failed, if it did. */
  addError: string | null
  onOpen: () => void
  onWeight: (weight: string) => void
  onRemove: () => void
  onRetry: () => void
  onAdd: (grams: number) => void
}

const per100Of = (item: Item): Macros => ({
  kcal: item.per100.kcal ?? 0,
  protein: item.per100.protein ?? 0,
  carbs: item.per100.carbs ?? 0,
  fat: item.per100.fat ?? 0,
  fiber: item.per100.fiber,
  sugar: item.per100.sugar,
  salt: item.per100.salt,
})

const ratioText = (r: number | null) => (r === null ? null : `${formatNumber(r, 1)} g protein / 100 kcal`)

/** One scanned product: open with its weight and numbers, or folded to a line for comparing. */
export function CheckCard(props: Props) {
  const { entry, open, complete, targets, eaten, addedTo } = props
  const titleId = useId()
  const weightId = useId()
  const item = entry.item
  const title = item?.name ?? entry.barcode
  const n = parseNumber(entry.weight)
  const grams = n !== null && !Number.isNaN(n) && n > 0 ? n : null
  const unit = item?.basis ?? 'g'
  const per100 = item ? per100Of(item) : null
  const numbers = per100 && grams !== null ? checkNumbers(per100, grams) : null
  const ratio = per100 ? checkNumbers(per100, 100).proteinPer100kcal : null
  // Once added, today's diary already holds it: what's left now, without counting it twice.
  const left =
    numbers && targets ? leftAfter(targets, eaten, addedTo ? { kcal: 0, protein: 0 } : numbers.macros) : null

  const remove = (
    <button
      type="button"
      aria-label={`Remove ${title}`}
      className="-mr-2 -mt-1 grid h-11 w-11 shrink-0 place-items-center text-xl leading-none text-danger"
      onClick={props.onRemove}
    >
      ×
    </button>
  )

  return (
    <section aria-labelledby={titleId} className={`rounded-xl border bg-surface px-3 py-2.5 ${open ? 'border-accent' : 'border-line'}`}>
      <div className="flex items-start justify-between gap-2">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={props.onOpen} aria-expanded={open}>
          <h4 id={titleId} className="truncate font-semibold">
            {title}
          </h4>
          {item?.brand && <div className="truncate text-xs text-muted">{item.brand}</div>}
          {!open && entry.status === 'found' && (
            <div className="flex justify-between gap-2 text-xs text-muted">
              <span>
                {numbers ? `${formatNumber(numbers.macros.kcal)} kcal · ${formatNumber(grams!)} ${unit}` : 'No weight yet'}
              </span>
              <span>
                {numbers ? `P ${formatNumber(numbers.macros.protein, 1)}` : ''}
                {ratio !== null ? ` · ${formatNumber(ratio, 1)} g / 100 kcal` : ''}
              </span>
            </div>
          )}
        </button>
        {remove}
      </div>

      {entry.status === 'not-found' && (
        <p className="mt-1 text-sm text-danger">Not in Open Food Facts. Create it as a custom food in Add food if you want it.</p>
      )}
      {entry.status === 'error' && (
        <div className="mt-1 flex items-center justify-between gap-2">
          <p className="text-sm text-danger">No connection. The lookup didn't go through.</p>
          <Button className="px-3 py-1.5 text-sm" onClick={props.onRetry}>
            Retry
          </Button>
        </div>
      )}

      {open && item && per100 && (
        <div className="mt-2 space-y-2">
          {!complete && <p className="text-sm text-warn">Open Food Facts has incomplete nutrition for this product.</p>}
          <div className="flex items-center gap-2">
            <label htmlFor={weightId} className="text-sm text-muted">
              Weight
            </label>
            <input
              id={weightId}
              className={`${inputCls} !w-24 text-right ${grams === null ? '!border-accent' : ''}`}
              inputMode="decimal"
              placeholder="?"
              value={entry.weight}
              onChange={(e) => props.onWeight(e.target.value)}
              onFocus={(e) => e.target.select()}
            />
            <span className="text-sm text-muted">{unit}</span>
            {entry.weightFromPackage ? (
              <span className="text-xs text-muted">{isFood(item) ? '· serving size' : '· package weight'}</span>
            ) : (
              grams === null && <span className="text-xs text-warn">· no package weight, type it</span>
            )}
          </div>

          {numbers ? (
            <>
              <div className="flex items-end justify-between gap-2">
                <span className="text-3xl font-extrabold">
                  {formatNumber(numbers.macros.kcal)} <span className="text-sm font-normal text-muted">kcal</span>
                </span>
                {ratio !== null && <span className="rounded-md bg-surface-2 px-2 py-0.5 text-xs">{ratioText(ratio)}</span>}
              </div>
              <div className="flex gap-4 text-sm">
                <span>
                  P <b>{formatNumber(numbers.macros.protein, 1)}</b> g
                </span>
                <span>
                  C <b>{formatNumber(numbers.macros.carbs, 1)}</b> g
                </span>
                <span>
                  F <b>{formatNumber(numbers.macros.fat, 1)}</b> g
                </span>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted">
              Per 100 {unit}: {formatNumber(per100.kcal)} kcal · P {formatNumber(per100.protein, 1)} · C{' '}
              {formatNumber(per100.carbs, 1)} · F {formatNumber(per100.fat, 1)}
              {ratio !== null && ` · ${ratioText(ratio)}`}
            </p>
          )}

          {targets && (
            <p className="border-t border-line pt-2 text-sm">
              {left ? (
                <>
                  <span className={left.kcal < 0 ? 'text-danger' : ''}>
                    {addedTo ? 'Left now' : 'After this'}:{' '}
                    <b>{left.kcal < 0 ? `${formatNumber(-left.kcal)} kcal over` : `${formatNumber(left.kcal)} kcal left`}</b>
                  </span>{' '}
                  ·{' '}
                  <b>{left.protein > 0 ? `${formatNumber(left.protein)} g protein to go` : 'protein target reached'}</b>
                </>
              ) : (
                <span className="text-muted">Enter the weight to see what it leaves you.</span>
              )}
            </p>
          )}

          {complete && grams !== null && (
            <Button className="w-full" disabled={!!addedTo} onClick={() => props.onAdd(grams)}>
              {addedTo ? `✓ Added to ${addedTo}` : 'Add to diary'}
            </Button>
          )}
          {props.addError && <p className="text-sm text-danger">{props.addError}</p>}
        </div>
      )}
    </section>
  )
}
