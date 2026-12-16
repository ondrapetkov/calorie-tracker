import { useId } from 'react'
import { Button } from '../../components/ui'
import { SLOTS, SLOT_LABELS, type Slot } from '../../domain/nutrition'

/** Bottom dialog choosing the diary slot to add to; null when cancelled. */
export function SlotDialog({ initial, onPick }: { initial: Slot; onPick: (slot: Slot | null) => void }) {
  const titleId = useId()
  return (
    <div className="fixed inset-0 z-50 !m-0 flex items-end bg-black/60">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="mx-auto w-full max-w-xl rounded-t-2xl bg-surface px-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-5"
      >
        <h3 id={titleId} className="text-lg font-semibold">
          Add to which meal?
        </h3>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {SLOTS.map((s) => (
            <Button key={s} variant={s === initial ? 'primary' : 'secondary'} onClick={() => onPick(s)}>
              {SLOT_LABELS[s]}
            </Button>
          ))}
        </div>
        <Button variant="ghost" className="mt-2 w-full" onClick={() => onPick(null)}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
