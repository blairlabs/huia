import { useRef, useState } from "react";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { PlusIcon, XIcon } from "lucide-react";
import { FieldErrors } from "@/components/forms/field-errors";
import { useFieldContext } from "@/components/forms/form-context";
import { Row, Stack } from "@/components/layout";
import { SortableDragHandle } from "@/components/sortable-drag-handle";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { reorderByDragEvent } from "@/lib/dnd-reorder";
import { cn } from "@/lib/utils";
import {
  participantFieldOptionDraft,
  type ParticipantFieldOptionDraft,
} from "@/features/events/participant-field-form";
import { MAX_PARTICIPANT_FIELD_OPTIONS } from "@/shared/limits";

function moveItem<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);

  if (moved !== undefined) next.splice(to, 0, moved);

  return next;
}

function OptionRow({
  option,
  index,
  lastIndex,
  disabled,
  inputRef,
  onChange,
  onRemove,
  onMove,
  onBlur,
}: {
  option: ParticipantFieldOptionDraft;
  index: number;
  lastIndex: number;
  disabled: boolean;
  inputRef: (element: HTMLInputElement | null) => void;
  onChange: (text: string) => void;
  onRemove: () => void;
  onMove: (delta: number) => void;
  onBlur: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: option.id,
    disabled,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "rounded-lg border border-input bg-background pr-1 pl-0.5",
        isDragging && "shadow-lg",
      )}
    >
      <Row gap={1}>
        {disabled ? null : (
          <SortableDragHandle
            attributes={attributes}
            listeners={listeners}
            label={`Reorder option ${index + 1}`}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;

              const delta = event.key === "ArrowUp" ? -1 : 1;
              const target = index + delta;

              if (target < 0 || target > lastIndex) return;

              event.preventDefault();
              onMove(delta);
            }}
          />
        )}
        <Input
          ref={inputRef}
          value={option.text}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          aria-label={`Option ${index + 1}`}
          placeholder={`Option ${index + 1}`}
          disabled={disabled}
          className="border-0 bg-transparent shadow-none"
        />
        {disabled ? null : (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove option ${index + 1}`}
            onClick={onRemove}
          >
            <XIcon />
          </Button>
        )}
      </Row>
    </div>
  );
}

export function ParticipantFieldOptionsField({
  id,
  disabled = false,
}: {
  id: string;
  disabled?: boolean;
}) {
  const field = useFieldContext<ParticipantFieldOptionDraft[]>();
  const options = field.state.value;
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const focusId = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const labelId = `${id}-label`;

  function update(next: ParticipantFieldOptionDraft[]) {
    field.handleChange(next);
  }

  function addOption() {
    const draft = participantFieldOptionDraft();
    update([...options, draft]);
    focusId.current = draft.id;
  }

  function moveOption(from: number, to: number) {
    const option = options[from];

    if (!option) return;

    update(moveItem(options, from, to));
    setAnnouncement(`${option.text || "Option"} moved to position ${to + 1}`);
  }

  const atLimit = options.length >= MAX_PARTICIPANT_FIELD_OPTIONS;

  return (
    <Field invalid={isInvalid}>
      <FieldLabel id={labelId}>Options *</FieldLabel>
      <Stack gap={2} className="w-full">
        {options.length > 0 ? (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={(event) => {
              const draggedId = String(event.active.id);
              const next = reorderByDragEvent(options, event, (option) => option.id);
              const position = next?.findIndex((option) => option.id === draggedId) ?? -1;

              if (!next) return;

              update(next);
              setAnnouncement(
                `${next[position]?.text || "Option"} moved to position ${position + 1}`,
              );
            }}
          >
            <SortableContext
              items={options.map((option) => option.id)}
              strategy={verticalListSortingStrategy}
            >
              <fieldset
                aria-labelledby={labelId}
                className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0"
              >
                {options.map((option, index) => (
                  <OptionRow
                    key={option.id}
                    option={option}
                    index={index}
                    lastIndex={options.length - 1}
                    disabled={disabled}
                    inputRef={(element) => {
                      if (!element) {
                        inputs.current.delete(option.id);

                        return;
                      }

                      inputs.current.set(option.id, element);

                      if (focusId.current === option.id) {
                        focusId.current = null;
                        element.focus();
                      }
                    }}
                    onChange={(text) =>
                      update(
                        options.map((current) =>
                          current.id === option.id ? { ...current, text } : current,
                        ),
                      )
                    }
                    onRemove={() => update(options.filter((current) => current.id !== option.id))}
                    onMove={(delta) => moveOption(index, index + delta)}
                    onBlur={field.handleBlur}
                  />
                ))}
              </fieldset>
            </SortableContext>
          </DndContext>
        ) : null}
        {disabled ? null : (
          <Button
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={addOption}
            disabled={atLimit}
            title={
              atLimit
                ? `A participant field can have up to ${MAX_PARTICIPANT_FIELD_OPTIONS} options`
                : undefined
            }
          >
            <PlusIcon />
            Add option
          </Button>
        )}
      </Stack>
      <output aria-live="polite" className="sr-only">
        {announcement}
      </output>
      {isInvalid ? <FieldErrors errors={field.state.meta.errors} /> : null}
    </Field>
  );
}
