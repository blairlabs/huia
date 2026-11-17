import { useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { ListPlusIcon, PlusIcon } from "lucide-react";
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
import {
  DeleteRowButton,
  EditRowButton,
  SortableList,
  SortableListRow,
} from "@/components/sortable-list";
import { Skeleton } from "@/components/ui/skeleton";
import { DeleteParticipantFieldDialog } from "@/features/events/delete-participant-field-dialog";
import { useResetFormOnOpen } from "@/hooks/use-reset-form-on-open";
import { toastError } from "@/lib/toast";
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
      trigger={<EditRowButton label="Edit field" />}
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
