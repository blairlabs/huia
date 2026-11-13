import { useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAppForm, useAppFormContext } from "@/components/forms/form";
import { Button } from "@/components/ui/button";
import { SettingsGroup, SettingsSection } from "@/components/settings/settings-layout";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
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
import { Skeleton } from "@/components/ui/skeleton";
import { DeleteParticipantFieldDialog } from "@/features/events/delete-participant-field-dialog";
import { useResetFormOnOpen } from "@/hooks/use-reset-form-on-open";
import { toastError } from "@/lib/toast";
import { MAX_PARTICIPANT_FIELDS } from "@/shared/limits";

type FieldType = "text" | "textarea" | "select" | "checkbox";

const fieldTypeLabels: Record<FieldType, string> = {
  text: "Short text",
  textarea: "Long text",
  select: "Dropdown",
  checkbox: "Checkbox",
};

const fieldTypeOptions = Object.entries(fieldTypeLabels).map(([value, label]) => ({
  value,
  label,
}));

type FieldFormValues = {
  label: string;
  type: FieldType;
  required: boolean;
  optionsText: string;
};

const emptyFieldForm = (): FieldFormValues => ({
  label: "",
  type: "text",
  required: false,
  optionsText: "",
});

const fieldFormSchema = z
  .object({
    label: z.string().trim().min(1, "Label is required"),
    type: z.enum(["text", "textarea", "select", "checkbox"]),
    required: z.boolean(),
    optionsText: z.string(),
  })
  .superRefine((value, ctx) => {
    if (value.type !== "select") return;
    const options = parseSelectOptions(value.type, value.optionsText);

    if (!options?.length) {
      ctx.addIssue({
        code: "custom",
        message: "Add at least one option",
        path: ["optionsText"],
      });
    }
  });

function parseSelectOptions(type: FieldType, optionsText: string) {
  if (type !== "select") return undefined;

  return optionsText
    .split("\n")
    .map((o) => o.trim())
    .filter(Boolean);
}

function fieldFormValues(field: ParticipantField): FieldFormValues {
  return {
    label: field.label,
    type: field.type,
    required: field.required,
    optionsText: (field.options ?? []).join("\n"),
  };
}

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
  const form = useAppFormContext({ defaultValues: emptyFieldForm() });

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
  actions,
}: {
  field: ParticipantField;
  showHasData?: boolean;
  actions: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-3 sm:px-6">
      <Row gap={2} className="min-w-0 flex-wrap">
        <span className="truncate text-sm font-medium">{field.label}</span>
        <Badge variant="outline">{fieldTypeLabels[field.type]}</Badge>
        {field.required ? <Badge variant="secondary">Required</Badge> : null}
        {showHasData && field.hasAnswers ? <Badge variant="secondary">Has data</Badge> : null}
      </Row>
      {actions}
    </div>
  );
}

function FieldRowSkeleton({ showRequiredBadge = false }: { showRequiredBadge?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-3 sm:px-6">
      <Row gap={2}>
        <LineSkeleton className="text-sm font-medium w-36" />
        <Skeleton className="h-5 w-12 rounded-4xl" />
        {showRequiredBadge ? <Skeleton className="h-5 w-16 rounded-4xl" /> : null}
      </Row>
      <Row gap={1}>
        <Skeleton className="size-7 rounded-[min(var(--radius-md),12px)]" />
        <Skeleton className="size-7 rounded-[min(var(--radius-md),12px)]" />
      </Row>
    </div>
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

  const active = fields.filter((f) => f.archivedAt === undefined);
  const archived = fields.filter((f) => f.archivedAt !== undefined);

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
          <SettingsGroup>
            {active.map((field) => (
              <FieldRow
                key={field._id}
                field={field}
                actions={
                  <Row gap={1} className="shrink-0">
                    <EditFieldDialog field={field} />
                    <DeleteParticipantFieldDialog fieldId={field._id} fieldLabel={field.label}>
                      <Button variant="ghost" size="icon-sm" aria-label="Delete field">
                        <Trash2Icon size={16} />
                      </Button>
                    </DeleteParticipantFieldDialog>
                  </Row>
                }
              />
            ))}
          </SettingsGroup>
        ) : (
          <Empty className="rounded-2xl border py-10 md:py-10">
            <EmptyHeader>
              <EmptyTitle>No participant fields yet</EmptyTitle>
              <EmptyDescription>
                Add a field to collect extra details when participants register.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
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
      pendingLabel: ReactNode;
      requireDirty?: boolean;
      requireNonEmpty?: string[];
      children: ReactNode;
    }>;
  };
  submitLabel: ReactNode;
  pendingLabel: ReactNode;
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
            <DialogPanel className="flex flex-col gap-4">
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
    defaultValues: fieldFormValues(field),
    validators: { onSubmit: fieldFormSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = fieldFormSchema.parse(value);
        await update({
          fieldId: field._id,
          label: parsed.label,
          type: field.hasAnswers ? undefined : parsed.type,
          required: parsed.required,
          options:
            field.hasAnswers && field.type === "select"
              ? undefined
              : parseSelectOptions(parsed.type, parsed.optionsText),
        });
        setOpen(false);
      } catch (err) {
        toastError(err, "Could not update field");
      }
    },
  });

  useResetFormOnOpen(open, form, fieldFormValues(field));

  return (
    <FieldFormDialog
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label="Edit field" title="Edit field">
          <PencilIcon size={16} />
        </Button>
      }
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
    defaultValues: emptyFieldForm(),
    validators: { onSubmit: fieldFormSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = fieldFormSchema.parse(value);
        await create({
          eventId,
          label: parsed.label,
          type: parsed.type,
          required: parsed.required,
          options: parseSelectOptions(parsed.type, parsed.optionsText),
        });
        setOpen(false);
      } catch (err) {
        toastError(err, "Could not add field");
      }
    },
  });

  useResetFormOnOpen(open, form, emptyFieldForm());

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
