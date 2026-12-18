import type { DragEndEvent } from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";

function sortableIndexes<T>(
  items: T[],
  activeId: string | number,
  overId: string | number,
  getId: (item: T) => string | number,
): readonly [number, number] | null {
  const oldIndex = items.findIndex((item) => getId(item) === activeId);
  const newIndex = items.findIndex((item) => getId(item) === overId);

  return oldIndex >= 0 && newIndex >= 0 ? [oldIndex, newIndex] : null;
}

/** Returns a reordered copy of `items` after a drag-and-drop event, or `null` if the drop target is missing, unchanged, or not found in `items`. */
export function reorderByDragEvent<T>(
  items: T[],
  event: DragEndEvent,
  getId: (item: T) => string | number,
): T[] | null {
  const { active, over } = event;

  if (!over || active.id === over.id) return null;

  const indexes = sortableIndexes(items, active.id, over.id, getId);

  return indexes ? arrayMove(items, indexes[0], indexes[1]) : null;
}
