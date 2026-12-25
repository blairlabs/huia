import type { DragEndEvent } from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";

/** Returns a reordered copy of `items` after a drag-and-drop event, or `null` if the drop target is missing, unchanged, or not found in `items`. */
export function reorderByDragEvent<T>(
  items: T[],
  event: DragEndEvent,
  getId: (item: T) => string | number,
): T[] | null {
  const { active, over } = event;

  if (!over || active.id === over.id) return null;

  const oldIndex = items.findIndex((item) => getId(item) === active.id);
  const newIndex = items.findIndex((item) => getId(item) === over.id);

  return oldIndex >= 0 && newIndex >= 0 ? arrayMove(items, oldIndex, newIndex) : null;
}
