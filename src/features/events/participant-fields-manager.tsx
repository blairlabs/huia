import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";
import { useMutation } from "convex/react";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { ListPlusIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAppForm, useAppFormContext } from "@/components/forms/form";
import { Button } from "@/components/ui/button";
import { SettingsGroup, SettingsSection } from "@/components/settings/settings-layout";
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { LineSkeleton } from "@/components/line-skeleton";
import { Row, Stack } from "@/components/layout";
import { SortableDragHandle } from "@/components/sortable-drag-handle";
import { Card } from "@/components/ui/card";
import { useSortableSensors } from "@/hooks/use-sortable-sensors";
import { Skeleton } from "@/components/ui/skeleton";
import { DeleteParticipantFieldDialog } from "@/features/events/delete-participant-field-dialog";
import { useResetFormOnOpen } from "@/hooks/use-reset-form-on-open";
import { toastError } from "@/lib/toast";
import { reorderByDragEvent } from "@/lib/dnd-reorder";
import { cn } from "@/lib/utils";
import { MAX_PARTICIPANT_FIELDS } from "@/shared/limits";
import type { ParticipantFieldType } from "@/shared/participant-fields";
import {
  emptyParticipantFieldForm,
  participantFieldFormSchema,
  participantFieldFormValues,
} from "@/features/events/participant-field-form";
import { EmptyState } from "@/components/empty-state";
import { isActiveParticipantField } from "@/shared/participant-field-state";

const fieldTypeLabels: Record<ParticipantFieldType, string> = {
  text: "Short text",
  textarea: "Long text",
  select: "Dropdown",
  checkbox: "Checkbox",
};

const fieldTypeOptions = Object.entries(fieldTypeLabels).map(([value, label]) => ({
  value,
  label,
}));

function ParticipantFieldFormFields({
  idPrefix,
  typeDisabled,
  typeDisabledHint,
  labelPlaceholder,
  optionsDisabled,
}: {
  idPrefix: string;
  typeDisabled?: boolean;
  typeDisabledHint?: string;
  labelPlaceholder?: string;
  optionsDisabled?: boolean;
}) {
  const form = useAppFormContext({ defaultValues: emptyParticipantFieldForm() });

  return (
    <Stack gap={4}>
      <form.AppField name="label">
        {(field) => (
          <field.TextField
            id={`${idPrefix}-label`}
            label="Label"
            placeholder={labelPlaceholder}
            required
            autoFocus
          />
        )}
      </form.AppField>
      <form.AppField name="filledBy">
        {(field) => (
          <field.SelectField
            id={`${idPrefix}-filled-by`}
            label="Filled by"
            options={[
              { value: "participant", label: "Participant" },
              { value: "admin", label: "Admin only" },
            ]}
          />
        )}
      </form.AppField>
      <form.AppField name="type">
        {(field) => (
          <field.SelectField
            id={`${idPrefix}-type`}
            label="Type"
            description={typeDisabledHint}
            disabled={typeDisabled}
            placeholder="Select type"
            options={fieldTypeOptions}
          />
        )}
      </form.AppField>
      <form.Subscribe selector={(state) => state.values.type}>
        {(type) =>
          type === "select" ? (
            <form.AppField name="optionsText">
              {(field) => (
                <field.TextareaField
                  id={`${idPrefix}-options`}
                  label="Options (one per line)"
                  required
                  disabled={optionsDisabled}
                />
              )}
            </form.AppField>
          ) : null
        }
      </form.Subscribe>
      <form.AppField name="required">
        {(field) => <field.CheckboxField id={`${idPrefix}-required`} label="Required" />}
      </form.AppField>
    </Stack>
  );
}

type ParticipantField = FunctionReturnType<typeof api.participantFields.listForEvent>[number];

function FieldRow({
  field,
  showHasData,
  handle,
  actions,
}: {
  field: ParticipantField;
  showHasData?: boolean;
  handle?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <Row gap={4} className={cn("justify-between py-3 pr-4", handle ? "pl-2" : "pl-4")}>
      <Row gap={2} className="min-w-0 flex-wrap">
        {handle}
        <span className="truncate text-sm font-medium">{field.label}</span>
        <Badge variant="outline">{fieldTypeLabels[field.type]}</Badge>
        {field.required ? <Badge variant="secondary">Required</Badge> : null}
        {showHasData && field.hasAnswers ? <Badge variant="secondary">Has data</Badge> : null}
      </Row>
      {actions}
    </Row>
  );
}

function FieldRowSkeleton({ showRequiredBadge = false }: { showRequiredBadge?: boolean }) {
  return (
    <Row gap={4} className="justify-between py-3 pr-4 pl-2">
      <Row gap={2}>
        <Skeleton className="size-7 rounded-md sm:size-6" />
        <LineSkeleton className="text-sm font-medium w-36" />
        <Skeleton className="h-5 w-12 rounded-4xl" />
        {showRequiredBadge ? <Skeleton className="h-5 w-16 rounded-4xl" /> : null}
      </Row>
      <Row gap={1}>
        <Skeleton className="size-7 rounded-[min(var(--radius-md),12px)]" />
        <Skeleton className="size-7 rounded-[min(var(--radius-md),12px)]" />
      </Row>
    </Row>
  );
}

const FIELDS_TITLE = "Participant fields";
const FIELDS_DESCRIPTION = "Questions participants answer when they register.";

function ParticipantFieldsManagerSkeleton() {
  return (
    <SettingsSection
      title={FIELDS_TITLE}
      description={FIELDS_DESCRIPTION}
      action={
        <Skeleton className="h-7 w-[5.75rem] shrink-0 rounded-[min(var(--radius-md),12px)]" />
      }
    >
      <SettingsGroup>
        <FieldRowSkeleton showRequiredBadge />
        <FieldRowSkeleton />
      </SettingsGroup>
    </SettingsSection>
  );
}

export function ParticipantFieldsManager({ eventId }: { eventId: Id<"events"> }) {
  const { data: fields } = useQuery(convexQuery(api.participantFields.listForEvent, { eventId }));

  const [showArchived, setShowArchived] = useState(false);

  if (fields === undefined) return <ParticipantFieldsManagerSkeleton />;

  const active = fields.filter(isActiveParticipantField);
  const archived = fields.filter((field) => !isActiveParticipantField(field));

  return (
    <>
      <SettingsSection
        title={FIELDS_TITLE}
        description={FIELDS_DESCRIPTION}
        action={
          <AddFieldDialog eventId={eventId} disabled={active.length >= MAX_PARTICIPANT_FIELDS} />
        }
      >
        {active.length > 0 ? (
          <SortableFieldList eventId={eventId} fields={active} />
        ) : (
          <EmptyState
            bordered
            icon={ListPlusIcon}
            title="No participant fields yet"
            description="Add a field to collect extra details when participants register."
            action={<AddFieldDialog eventId={eventId} />}
          />
        )}
      </SettingsSection>

      {archived.length > 0 ? (
        <SettingsSection
          title="Archived fields"
          description={`${archived.length} archived field(s). Recover one to ask it again.`}
          action={
            <Button variant="outline" size="sm" onClick={() => setShowArchived((show) => !show)}>
              {showArchived ? "Hide archived" : "Show archived"}
            </Button>
          }
        >
          {showArchived ? (
            <SettingsGroup>
              {archived.map((field) => (
                <FieldRow
                  key={field._id}
                  field={field}
                  showHasData
                  actions={<RestoreFieldButton fieldId={field._id} />}
                />
              ))}
            </SettingsGroup>
          ) : null}
        </SettingsSection>
      ) : null}
    </>
  );
}

function fieldReorderAnnouncements(fields: ParticipantField[]): Announcements {
  const label = (id: UniqueIdentifier | undefined) =>
    fields.find((field) => field._id === id)?.label ?? "field";

  const position = (id: UniqueIdentifier | undefined) =>
    `position ${fields.findIndex((field) => field._id === id) + 1} of ${fields.length}`;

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

type FieldDrop = {
  fieldIds: Id<"participantFields">[];
  settledFields: ParticipantField[] | null;
};

function orderFieldsBy(fields: ParticipantField[], fieldIds: Id<"participantFields">[]) {
  const position = new Map(fieldIds.map((fieldId, index) => [fieldId, index]));
  const rank = (field: ParticipantField) => position.get(field._id) ?? fieldIds.length;

  return fields.toSorted((a, b) => rank(a) - rank(b));
}

function SortableFieldList({
  eventId,
  fields,
}: {
  eventId: Id<"events">;
  fields: ParticipantField[];
}) {
  const sensors = useSortableSensors();
  const [draggingId, setDraggingId] = useState<UniqueIdentifier | null>(null);
  const [drop, setDrop] = useState<FieldDrop | null>(null);
  const renderedFields = useRef(fields);
  const reorder = useMutation(api.participantFields.reorder);

  const holdingDrop =
    drop !== null && (drop.settledFields === null || drop.settledFields === fields);

  const ordered = holdingDrop ? orderFieldsBy(fields, drop.fieldIds) : fields;
  const dragging = ordered.find((field) => field._id === draggingId);

  useLayoutEffect(() => {
    renderedFields.current = fields;
  }, [fields]);

  async function handleDragEnd(event: DragEndEvent) {
    setDraggingId(null);
    const reordered = reorderByDragEvent(ordered, event, (field) => field._id);

    if (!reordered) return;
    const fieldIds = reordered.map((field) => field._id);

    setDrop({ fieldIds, settledFields: null });

    try {
      await reorder({ eventId, fieldIds });
      setDrop((current) =>
        current?.fieldIds === fieldIds
          ? { fieldIds, settledFields: renderedFields.current }
          : current,
      );
    } catch (err) {
      setDrop((current) => (current?.fieldIds === fieldIds ? null : current));
      toastError(err, "Could not reorder fields");
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={{ announcements: fieldReorderAnnouncements(ordered) }}
      onDragStart={({ active }) => setDraggingId(active.id)}
      onDragCancel={() => setDraggingId(null)}
      onDragEnd={handleDragEnd}
    >
      <SortableContext
        items={ordered.map((field) => field._id)}
        strategy={verticalListSortingStrategy}
      >
        <SettingsGroup>
          {ordered.map((field) => (
            <SortableFieldRow key={field._id} field={field} />
          ))}
        </SettingsGroup>
      </SortableContext>
      <DragOverlay>
        {dragging ? (
          <Card inert aria-hidden className="shadow-lg">
            <FieldRow
              field={dragging}
              handle={<SortableDragHandle />}
              actions={
                <Row gap={1} className="shrink-0">
                  {editFieldButton}
                  {deleteFieldButton}
                </Row>
              }
            />
          </Card>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

const editFieldButton = (
  <Button variant="ghost" size="icon-sm" aria-label="Edit field" title="Edit field">
    <PencilIcon size={16} />
  </Button>
);

const deleteFieldButton = (
  <Button variant="ghost" size="icon-sm" aria-label="Delete field">
    <Trash2Icon size={16} />
  </Button>
);

function FieldRowActions({ field }: { field: ParticipantField }) {
  return (
    <Row gap={1} className="shrink-0">
      <EditFieldDialog field={field} />
      <DeleteParticipantFieldDialog fieldId={field._id} fieldLabel={field.label}>
        {deleteFieldButton}
      </DeleteParticipantFieldDialog>
    </Row>
  );
}

function SortableFieldRow({ field }: { field: ParticipantField }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: field._id,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && "opacity-40")}
    >
      <FieldRow
        field={field}
        handle={
          <SortableDragHandle
            attributes={attributes}
            listeners={listeners}
            label={`Reorder ${field.label}`}
          />
        }
        actions={<FieldRowActions field={field} />}
      />
    </div>
  );
}

function FieldFormDialog({
  trigger,
  title,
  open,
  onOpenChange,
  form,
  submitLabel,
  pendingLabel,
  requireDirty = false,
  fieldFormProps,
}: {
  trigger: ReactElement;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: {
    handleSubmit: () => void;
    AppForm: React.ComponentType<{ children?: ReactNode }>;
    SubmitButton: React.ComponentType<{
      pendingLabel: string;
      requireDirty?: boolean;
      requireNonEmpty?: string[];
      children: string;
    }>;
  };
  submitLabel: string;
  pendingLabel: string;
  requireDirty?: boolean;
  fieldFormProps: ComponentProps<typeof ParticipantFieldFormFields>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            form.handleSubmit();
          }}
          className="contents"
        >
          <form.AppForm>
            <DialogPanel render={<Stack />}>
              <ParticipantFieldFormFields {...fieldFormProps} />
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
              <form.SubmitButton
                pendingLabel={pendingLabel}
                requireDirty={requireDirty}
                requireNonEmpty={["label"]}
              >
                {submitLabel}
              </form.SubmitButton>
            </DialogFooter>
          </form.AppForm>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function EditFieldDialog({ field }: { field: ParticipantField }) {
  const update = useMutation(api.participantFields.update);
  const [open, setOpen] = useState(false);

  const form = useAppForm({
    defaultValues: participantFieldFormValues(field),
    validators: { onSubmit: participantFieldFormSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = participantFieldFormSchema.parse(value);
        await update({
          fieldId: field._id,
          label: parsed.label,
          type: field.hasAnswers ? undefined : parsed.type,
          required: parsed.required,
          filledBy: parsed.filledBy,
          options: field.hasAnswers && field.type === "select" ? undefined : parsed.options,
        });
        setOpen(false);
      } catch (err) {
        toastError(err, "Could not update field");
      }
    },
  });

  useResetFormOnOpen(open, form, participantFieldFormValues(field));

  return (
    <FieldFormDialog
      trigger={editFieldButton}
      title="Edit participant field"
      open={open}
      onOpenChange={setOpen}
      form={form}
      submitLabel="Save changes"
      pendingLabel="Saving…"
      requireDirty
      fieldFormProps={{
        idPrefix: `edit-field-${field._id}`,
        typeDisabled: field.hasAnswers,
        typeDisabledHint: field.hasAnswers
          ? "Type cannot be changed after answers exist."
          : undefined,
        optionsDisabled: field.hasAnswers,
      }}
    />
  );
}

function RestoreFieldButton({ fieldId }: { fieldId: Id<"participantFields"> }) {
  const restore = useMutation(api.participantFields.restore);
  const [pending, setPending] = useState(false);

  async function handleRestore() {
    setPending(true);

    try {
      await restore({ fieldId });
    } catch (err) {
      toastError(err, "Could not restore field");
    } finally {
      setPending(false);
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={handleRestore} disabled={pending}>
      {pending ? "Recovering…" : "Recover"}
    </Button>
  );
}

function AddFieldDialog({ eventId, disabled }: { eventId: Id<"events">; disabled?: boolean }) {
  const create = useMutation(api.participantFields.create);
  const [open, setOpen] = useState(false);

  const form = useAppForm({
    defaultValues: emptyParticipantFieldForm(),
    validators: { onSubmit: participantFieldFormSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = participantFieldFormSchema.parse(value);
        await create({ ...parsed, eventId });
        setOpen(false);
      } catch (err) {
        toastError(err, "Could not add field");
      }
    },
  });

  useResetFormOnOpen(open, form, emptyParticipantFieldForm());

  return (
    <FieldFormDialog
      trigger={
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          title={
            disabled
              ? `An event can have at most ${MAX_PARTICIPANT_FIELDS} active participant fields.`
              : undefined
          }
        >
          <PlusIcon size={16} />
          Add field
        </Button>
      }
      title="Add participant field"
      open={open}
      onOpenChange={setOpen}
      form={form}
      submitLabel="Add field"
      pendingLabel="Adding…"
      fieldFormProps={{ idPrefix: "field", labelPlaceholder: "Dietary requirements" }}
    />
  );
}
