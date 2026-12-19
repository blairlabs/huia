import { DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import type { DndContextProps } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";

/** `DndContext` wrapper preconfigured with pointer (5 px activation distance) and sortable keyboard sensors. */
export function SortableRoot(props: Omit<DndContextProps, "sensors">) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  return <DndContext {...props} sensors={sensors} />;
}
