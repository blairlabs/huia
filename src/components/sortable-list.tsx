import { useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { DragOverlay, closestCenter } from "@dnd-kit/core";
import type { Announcements, DragEndEvent, UniqueIdentifier } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { PencilIcon, Trash2Icon } from "lucide-react";
import { Row } from "@/components/layout";
import { SettingsGroup } from "@/components/settings/settings-layout";
import { SortableDragHandle } from "@/components/sortable-drag-handle";
import { SortableRoot } from "@/components/sortable-root";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { reorderByDragEvent } from "@/lib/dnd-reorder";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** Row layout for a sortable list item with an optional leading drag handle, wrapping content, and trailing actions. */
export function SortableListRow({
  handle,
  actions,
  children,
}: {
  handle?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <Row gap={4} className={cn("justify-between py-3 pr-4", handle ? "pl-2" : "pl-4")}>
      <Row gap={2} className="min-w-0 flex-wrap">
        {handle}
        {children}
      </Row>
      <Row gap={1} className="shrink-0">
        {actions}
      </Row>
    </Row>
  );
}

type RowButtonProps = Omit<ComponentProps<"button">, "children"> & { label: string };

/** Ghost icon button with a pencil icon and accessible `label` for editing a list row. */
export function EditRowButton({ label, ...props }: RowButtonProps) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} {...props}>
      <PencilIcon />
    </Button>
  );
}

/** Ghost icon button with a trash icon and accessible `label` for deleting a list row. */
export function DeleteRowButton({ label, ...props }: RowButtonProps) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} {...props}>
      <Trash2Icon />
    </Button>
  );
}

function reorderAnnouncements<T>(
  items: T[],
  getId: (item: T) => UniqueIdentifier,
  getLabel: (item: T) => string,
): Announcements {
  const label = (id: UniqueIdentifier) => {
    const item = items.find((candidate) => getId(candidate) === id);

    return item ? getLabel(item) : "item";
  };

  const position = (id: UniqueIdentifier) =>
    `position ${items.findIndex((item) => getId(item) === id) + 1} of ${items.length}`;

  return {
    onDragStart: ({ active }) => `Picked up ${label(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over ? `${label(active.id)} is over ${position(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `${label(active.id)} dropped at ${position(over.id)}.`
        : `${label(active.id)} dropped.`,
    onDragCancel: ({ active }) => `Reordering cancelled. ${label(active.id)} was not moved.`,
  };
}

function orderItemsBy<T, Id>(items: T[], ids: Id[], getId: (item: T) => Id) {
  const position = new Map(ids.map((id, index) => [id, index]));
  const rank = (item: T) => position.get(getId(item)) ?? ids.length;

  return items.toSorted((a, b) => rank(a) - rank(b));
}

type HeldDrop<T, Id> = { ids: Id[]; settledItems: T[] | null };

function SortableItem({
  id,
  label,
  disabled,
  children,
}: {
  id: UniqueIdentifier;
  label: string;
  disabled: boolean;
  children: (handle: ReactNode) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && "opacity-40")}
    >
      {children(
        disabled ? null : (
          <SortableDragHandle
            attributes={attributes}
            listeners={listeners}
            label={`Reorder ${label}`}
          />
        ),
      )}
    </div>
  );
}

/**
 * Vertical drag-and-drop list with screen-reader announcements, drag overlay, and optimistic drop ordering that reverts and shows an error toast if `onReorder` rejects.
 *
 * @template T - Item type in `items`.
 * @template Id - Unique identifier type returned by `getId`.
 */
export function SortableList<T, Id extends UniqueIdentifier>({
  items,
  getId,
  getLabel,
  disabled = false,
  onReorder,
  errorLabel,
  renderItem,
  renderOverlay,
}: {
  items: T[];
  getId: (item: T) => Id;
  getLabel: (item: T) => string;
  disabled?: boolean;
  onReorder: (ids: Id[]) => void | Promise<void>;
  errorLabel: string;
  renderItem: (item: T, handle: ReactNode) => ReactNode;
  renderOverlay: (item: T, handle: ReactNode) => ReactNode;
}) {
  const [draggingId, setDraggingId] = useState<UniqueIdentifier | null>(null);
  const [drop, setDrop] = useState<HeldDrop<T, Id> | null>(null);
  const renderedItems = useRef(items);

  const holdingDrop = drop !== null && (drop.settledItems === null || drop.settledItems === items);

  const ordered = holdingDrop ? orderItemsBy(items, drop.ids, getId) : items;
  const dragging = ordered.find((item) => getId(item) === draggingId);

  useLayoutEffect(() => {
    renderedItems.current = items;
  }, [items]);

  async function handleDragEnd(event: DragEndEvent) {
    setDraggingId(null);
    const reordered = reorderByDragEvent(ordered, event, getId);

    if (!reordered) return;
    const ids = reordered.map(getId);

    setDrop({ ids, settledItems: null });

    try {
      await onReorder(ids);
      setDrop((current) =>
        current?.ids === ids ? { ids, settledItems: renderedItems.current } : current,
      );
    } catch (cause) {
      setDrop((current) => (current?.ids === ids ? null : current));
      toastError(cause, errorLabel);
    }
  }

  return (
    <SortableRoot
      collisionDetection={closestCenter}
      accessibility={{ announcements: reorderAnnouncements(ordered, getId, getLabel) }}
      onDragStart={({ active }) => setDraggingId(active.id)}
      onDragCancel={() => setDraggingId(null)}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={ordered.map(getId)} strategy={verticalListSortingStrategy}>
        <SettingsGroup>
          {ordered.map((item) => (
            <SortableItem
              key={getId(item)}
              id={getId(item)}
              label={getLabel(item)}
              disabled={disabled}
            >
              {(handle) => renderItem(item, handle)}
            </SortableItem>
          ))}
        </SettingsGroup>
      </SortableContext>
      <DragOverlay>
        {dragging ? (
          <Card inert aria-hidden className="shadow-lg">
            {renderOverlay(dragging, <SortableDragHandle />)}
          </Card>
        ) : null}
      </DragOverlay>
    </SortableRoot>
  );
}
