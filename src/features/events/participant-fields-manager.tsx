import { useRef, useState } from "react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import type { z } from "zod";
import { ListPlusIcon, PlusIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAppFormContext } from "@/components/forms/form";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { SettingsGroup, SettingsSection } from "@/components/settings/settings-layout";
import { Badge } from "@/components/ui/badge";
import { LineSkeleton } from "@/components/line-skeleton";
import { Row, Stack } from "@/components/layout";
import {
  DeleteRowButton,
  EditRowButton,
  SortableList,
  SortableListRow,
} from "@/components/sortable-list";
import { Skeleton } from "@/components/ui/skeleton";
import { DeleteParticipantFieldDialog } from "@/features/events/delete-participant-field-dialog";
import { toastError } from "@/lib/toast";
import { MAX_PARTICIPANT_FIELDS } from "@/shared/limits";
import { activeParticipantFieldOptions } from "@/shared/participant-fields";
import type { ParticipantFieldOption, ParticipantFieldType } from "@/shared/participant-fields";
import {
  emptyParticipantFieldForm,
  participantFieldFormSchema,
  participantFieldFormValues,
} from "@/features/events/participant-field-form";
import type {
  ParticipantFieldFormValues,
  ParticipantFieldOptionDraft,
} from "@/features/events/participant-field-form";
import { EmptyState } from "@/components/empty-state";
import { ParticipantFieldOptionsField } from "@/features/events/participant-field-options";
import { isActiveParticipantField } from "@/shared/participant-field-state";
import { parseValidated } from "@/lib/schema-validator";

const fieldTypeLabels: Record<ParticipantFieldType, string> = {
  text: "Short text",
  textarea: "Long text",
  select: "Dropdown",
  checkbox: "Checkbox",
  phone: "Phone",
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
  savedOptions,
  optionUsage,
}: {
  idPrefix: string;
  typeDisabled?: boolean;
  typeDisabledHint?: string;
  labelPlaceholder?: string;
  savedOptions?: readonly ParticipantFieldOptionDraft[];
  optionUsage?: Readonly<Record<string, number>>;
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
            <form.AppField name="options">
              {() => (
                <ParticipantFieldOptionsField
                  id={`${idPrefix}-options`}
                  savedOptions={savedOptions}
                  optionUsage={optionUsage}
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
    <SortableListRow handle={handle} actions={actions}>
      <span className="truncate text-sm font-medium">{field.label}</span>
      <Badge variant="outline">{fieldTypeLabels[field.type]}</Badge>
      {field.required ? <Badge variant="secondary">Required</Badge> : null}
      {showHasData && field.hasAnswers ? <Badge variant="secondary">Has data</Badge> : null}
    </SortableListRow>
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

function ParticipantFieldsManagerSkeleton() {
  return (
    <div className="delayed-reveal">
      <SettingsSection
        title={FIELDS_TITLE}
        action={
          <Skeleton className="h-7 w-[5.75rem] shrink-0 rounded-[min(var(--radius-md),12px)]" />
        }
      >
        <SettingsGroup>
          <FieldRowSkeleton showRequiredBadge />
          <FieldRowSkeleton />
        </SettingsGroup>
      </SettingsSection>
    </div>
  );
}

/** Event settings manager for adding, editing, reordering, archiving, and restoring Participant Fields, with archived fields hidden until shown. */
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
            action={<AddFieldDialog eventId={eventId} />}
          />
        )}
      </SettingsSection>

      {archived.length > 0 ? (
        <SettingsSection
          title="Archived fields"
          description={`${archived.length} archived ${archived.length === 1 ? "field" : "fields"}.`}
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

function FieldRowActions({ field }: { field: ParticipantField }) {
  return (
    <>
      <EditFieldDialog field={field} />
      <DeleteParticipantFieldDialog fieldId={field._id} fieldLabel={field.label}>
        <DeleteRowButton label="Delete field" />
      </DeleteParticipantFieldDialog>
    </>
  );
}

function SortableFieldList({
  eventId,
  fields,
}: {
  eventId: Id<"events">;
  fields: ParticipantField[];
}) {
  const reorder = useMutation(api.participantFields.reorder);

  return (
    <SortableList
      items={fields}
      getId={(field) => field._id}
      getLabel={(field) => field.label}
      onReorder={async (fieldIds) => {
        await reorder({ eventId, fieldIds });
      }}
      errorLabel="Could not reorder fields"
      renderItem={(field, handle) => (
        <FieldRow field={field} handle={handle} actions={<FieldRowActions field={field} />} />
      )}
      renderOverlay={(field, handle) => (
        <FieldRow
          field={field}
          handle={handle}
          actions={
            <>
              <EditRowButton label="Edit field" />
              <DeleteRowButton label="Delete field" />
            </>
          }
        />
      )}
    />
  );
}

function FieldFormDialog({
  trigger,
  title,
  submitLabel,
  pendingLabel,
  errorLabel,
  requireDirty,
  defaultValues,
  onOpen,
  onSubmit,
  fieldFormProps,
}: {
  trigger: ReactElement;
  title: string;
  submitLabel: string;
  pendingLabel: string;
  errorLabel: string;
  requireDirty?: boolean;
  defaultValues: () => ParticipantFieldFormValues;
  onOpen?: () => void;
  onSubmit: (parsed: z.output<typeof participantFieldFormSchema>) => Promise<void>;
  fieldFormProps: ComponentProps<typeof ParticipantFieldFormFields>;
}) {
  const [open, setOpen] = useState(false);

  function handleOpenChange(next: boolean) {
    if (next) onOpen?.();
    setOpen(next);
  }

  return (
    <FormDialog<ParticipantFieldFormValues>
      open={open}
      onOpenChange={handleOpenChange}
      trigger={trigger}
      title={title}
      submitLabel={submitLabel}
      pendingLabel={pendingLabel}
      errorLabel={errorLabel}
      requireDirty={requireDirty}
      requireNonEmpty={["label"]}
      defaultValues={defaultValues()}
      getDefaultValues={defaultValues}
      validators={{ onSubmit: participantFieldFormSchema }}
      onSubmit={async ({ value }) =>
        await onSubmit(parseValidated(participantFieldFormSchema, value))
      }
    >
      <ParticipantFieldFormFields {...fieldFormProps} />
    </FormDialog>
  );
}

function EditFieldDialog({ field }: { field: ParticipantField }) {
  const update = useMutation(api.participantFields.update);

  const opened = useRef<{ options: ParticipantFieldOption[]; revision: number }>({
    options: activeParticipantFieldOptions(field.options),
    revision: field.optionsRevision,
  });

  return (
    <FieldFormDialog
      trigger={<EditRowButton label="Edit field" />}
      title="Edit participant field"
      submitLabel="Save changes"
      pendingLabel="Saving…"
      errorLabel="Could not update field"
      requireDirty
      defaultValues={() => participantFieldFormValues(field)}
      onOpen={() => {
        opened.current = {
          options: activeParticipantFieldOptions(field.options),
          revision: field.optionsRevision,
        };
      }}
      onSubmit={async (parsed) => {
        const { options: saved, revision } = opened.current;
        const next = parsed.options ?? [];

        const optionsChanged =
          next.length !== saved.length ||
          next.some(
            (option, index) =>
              option.id !== saved[index]?.id || option.label !== saved[index]?.label,
          );

        await update({
          fieldId: field._id,
          label: parsed.label,
          type: field.hasAnswers ? undefined : parsed.type,
          required: parsed.required,
          filledBy: parsed.filledBy,
          options: optionsChanged ? next : undefined,
          optionsRevision: optionsChanged ? revision : undefined,
        });
      }}
      fieldFormProps={{
        idPrefix: `edit-field-${field._id}`,
        typeDisabled: field.hasAnswers,
        typeDisabledHint: field.hasAnswers
          ? "Type cannot be changed after answers exist."
          : undefined,
        savedOptions: participantFieldFormValues(field).options,
        optionUsage: field.optionAnswerCounts,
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
    } catch (cause) {
      toastError(cause, "Could not restore field");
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
          <PlusIcon />
          Add field
        </Button>
      }
      title="Add participant field"
      submitLabel="Add field"
      pendingLabel="Adding…"
      errorLabel="Could not add field"
      defaultValues={emptyParticipantFieldForm}
      onSubmit={async (parsed) => {
        await create({ ...parsed, eventId });
      }}
      fieldFormProps={{ idPrefix: "field", labelPlaceholder: "Dietary requirements" }}
    />
  );
}
