import type { DraggableAttributes, DraggableSyntheticListeners } from "@dnd-kit/core";
import { GripVerticalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export function SortableDragHandle({
  attributes,
  listeners,
  label = "Drag to reorder",
}: {
  attributes?: DraggableAttributes;
  listeners?: DraggableSyntheticListeners;
  label?: string;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={label}
      className="cursor-grab touch-none text-muted-foreground active:cursor-grabbing"
      {...attributes}
      {...listeners}
    >
      <GripVerticalIcon />
    </Button>
  );
}
