import { Sheet } from '../../components/ui'
import { repo } from '../../db/repo'
import type { Food } from '../../db/schema'
import { FoodForm } from '../add-food/FoodForm'

/** A saved food's details, to read or edit; the same sheet from the Foods tab and a meal's ingredients. */
export function EditFoodSheet({ food, onClose }: { food: Food; onClose: () => void }) {
  return (
    <Sheet title="Edit food" onClose={onClose}>
      <p className="mb-4 text-sm text-muted">
        Past diary entries keep the values they were logged with; changes apply to future entries.
      </p>
      <FoodForm
        initial={food}
        onSubmit={async (input) => {
          await repo.updateFood(food.id, input)
          onClose()
        }}
        onDelete={async () => {
          await repo.deleteFood(food.id)
          onClose()
        }}
      />
    </Sheet>
  )
}
