import type { DraggableAttributes, DraggableSyntheticListeners } from "@dnd-kit/core";
import { GripVerticalIcon } from "lucide-react";
import type { KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";

/** Ghost icon button rendering a grip handle wired to `@dnd-kit/core` drag attributes and listeners. */
export function SortableDragHandle({
  attributes,
  listeners,
  label = "Drag to reorder",
  onKeyDown,
}: {
  attributes?: DraggableAttributes;
  listeners?: DraggableSyntheticListeners;
  label?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      className="cursor-grab touch-none text-muted-foreground active:cursor-grabbing"
      {...attributes}
      {...listeners}
      {...(onKeyDown ? { onKeyDown } : {})}
    >
      <GripVerticalIcon />
    </Button>
  );
}
