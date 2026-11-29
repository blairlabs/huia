import { useRef, useState } from "react";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { PlusIcon, XIcon } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { FieldErrors } from "@/components/forms/field-errors";
import { useFieldContext } from "@/components/forms/form-context";
import { Stack } from "@/components/layout";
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

function OptionRow({
  option,
  index,
  lastIndex,
  removeDisabled,
  inputRef,
  onChange,
  onRemove,
  onMove,
  onBlur,
}: {
  option: ParticipantFieldOptionDraft;
  index: number;
  lastIndex: number;
  removeDisabled: boolean;
  inputRef: (element: HTMLInputElement | null) => void;
  onChange: (text: string) => void;
  onRemove: () => void;
  onMove: (delta: number) => void;
  onBlur: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: option.id,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group flex items-center gap-0.5 rounded-md pr-0.5 transition-colors hover:bg-accent/50 focus-within:bg-accent/50 focus-within:ring-1 focus-within:ring-ring/48",
        isDragging && "bg-accent/60 shadow-sm",
      )}
    >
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
      <Input
        ref={inputRef}
        unstyled
        value={option.text}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || option.text.trim() !== "") return;

          event.preventDefault();
          onBlur();
        }}
        aria-label={`Option ${index + 1}`}
        placeholder={`Option ${index + 1}`}
        className="h-8 min-w-0 flex-1 px-1 text-sm"
      />
      <Button
        variant="ghost"
        size="icon-xs"
        disabled={removeDisabled}
        aria-label={`Remove option ${index + 1}`}
        className="text-muted-foreground opacity-64 group-hover:opacity-100 focus-visible:opacity-100"
        onClick={onRemove}
      >
        <XIcon />
      </Button>
    </div>
  );
}

export function ParticipantFieldOptionsField({
  id,
  fieldId,
  savedOptions,
  initialUsage,
}: {
  id: string;
  fieldId?: Id<"participantFields">;
  savedOptions?: readonly ParticipantFieldOptionDraft[];
  initialUsage?: Readonly<Record<string, number>>;
}) {
  const field = useFieldContext<ParticipantFieldOptionDraft[]>();
  const options = field.state.value;
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const focusId = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [confirming, setConfirming] = useState<ParticipantFieldOptionDraft | null>(null);

  const { data: queriedUsage } = useQuery({
    ...convexQuery(api.participantFields.optionUsage, fieldId ? { fieldId } : "skip"),
  });

  const usage = queriedUsage ?? initialUsage;
  const usageLoading = Boolean(fieldId) && usage === undefined;

  const labelId = `${id}-label`;

  function update(next: ParticipantFieldOptionDraft[]) {
    field.handleChange(next);
  }

  function addOption() {
    const draft = participantFieldOptionDraft();
    update([...options, draft]);
    focusId.current = draft.id;
  }

  function removeOption(option: ParticipantFieldOptionDraft) {
    update(options.filter((current) => current.id !== option.id));
    setConfirming(null);
    setAnnouncement(`${option.text || "Option"} removed`);
  }

  function requestRemove(option: ParticipantFieldOptionDraft) {
    if (usageLoading) return;

    if ((usage?.[option.id] ?? 0) > 0) {
      setConfirming(option);

      return;
    }

    removeOption(option);
  }

  function changeText(option: ParticipantFieldOptionDraft, text: string) {
    update(
      options.map((current) => (current.id === option.id ? { id: current.id, text } : current)),
    );
  }

  function restoreOrRemove(option: ParticipantFieldOptionDraft) {
    if (option.text.trim() !== "") {
      field.handleBlur();

      return;
    }

    const saved = savedOptions?.find((candidate) => candidate.id === option.id);

    if (!saved) {
      removeOption(option);
      setAnnouncement("Blank option removed");

      return;
    }

    changeText(option, saved.text);

    if (!usageLoading) requestRemove({ ...option, text: saved.text });
  }

  function moveOption(from: number, to: number) {
    const option = options[from];

    if (!option) return;

    update(arrayMove(options, from, to));
    setAnnouncement(`${option.text || "Option"} moved to position ${to + 1}`);
  }

  const atLimit = options.length >= MAX_PARTICIPANT_FIELD_OPTIONS;
  const confirmedCount = confirming ? (usage?.[confirming.id] ?? 0) : 0;

  return (
    <Field invalid={isInvalid}>
      <FieldLabel id={labelId}>Options *</FieldLabel>
      <Stack gap={1} className="w-full">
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
                className="m-0 flex min-w-0 flex-col gap-0.5 border-0 p-0"
              >
                {options.map((option, index) => (
                  <OptionRow
                    key={option.id}
                    option={option}
                    index={index}
                    lastIndex={options.length - 1}
                    removeDisabled={usageLoading}
                    inputRef={(element) => {
                      if (!element) return;

                      if (focusId.current === option.id) {
                        focusId.current = null;
                        element.focus();
                      }
                    }}
                    onChange={(text) => changeText(option, text)}
                    onRemove={() => requestRemove(option)}
                    onMove={(delta) => moveOption(index, index + delta)}
                    onBlur={() => restoreOrRemove(option)}
                  />
                ))}
              </fieldset>
            </SortableContext>
          </DndContext>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className="w-fit justify-start px-2 text-muted-foreground hover:text-foreground"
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
      </Stack>
      <output aria-live="polite" className="sr-only">
        {announcement}
      </output>
      {isInvalid ? <FieldErrors errors={field.state.meta.errors} /> : null}
      {confirming ? (
        <ActionConfirmationDialog
          open
          onOpenChange={(open) => {
            if (!open) setConfirming(null);
          }}
          title="Remove this option?"
          description={
            <>
              {confirming.text || "This option"} is answered by {confirmedCount}{" "}
              {confirmedCount === 1 ? "registration" : "registrations"}. Removing it takes it off
              the form, and those answers keep the label they were saved with.
            </>
          }
          confirmLabel="Remove option"
          confirmVariant="destructive"
          onConfirm={() => removeOption(confirming)}
        />
      ) : null}
    </Field>
  );
}
