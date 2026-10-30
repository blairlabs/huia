import { useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Delete02Icon, Edit02Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useAppForm, useAppFormContext } from "@/components/forms/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { LineSkeleton } from "@/components/line-skeleton";
import { Row, Stack } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/text";
import { DeleteParticipantFieldDialog } from "@/features/events/delete-participant-field-dialog";
import { CardTitleSkeleton } from "@/components/skeletons/skeleton-parts";
import { useResetFormOnOpen } from "@/hooks/use-reset-form-on-open";
import { toastError } from "@/lib/toast";
import { MAX_PARTICIPANT_FIELDS } from "@/shared/limits";
import type { ParticipantFieldFilledBy, ParticipantFieldType } from "@/shared/participant-answers";

type FieldFormValues = {
  label: string;
  type: ParticipantFieldType;
  filledBy: ParticipantFieldFilledBy;
  required: boolean;
  optionsText: string;
};

const FIELD_TYPE_LABELS: Record<ParticipantFieldType, string> = {
  text: "Short text",
  textarea: "Long text",
  select: "Dropdown",
  checkbox: "Checkbox",
  country: "Country",
};

const emptyFieldForm = (): FieldFormValues => ({
  label: "",
  type: "text",
  filledBy: "participant",
  required: false,
  optionsText: "",
});

const fieldFormSchema = z
  .object({
    label: z.string().trim().min(1, "Label is required"),
    type: z.enum(["text", "textarea", "select", "checkbox", "country"]),
    filledBy: z.enum(["participant", "admin"]),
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

function parseSelectOptions(type: ParticipantFieldType, optionsText: string) {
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
    filledBy: field.filledBy,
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
            disabled={typeDisabled}
            placeholder="Select type"
            options={Object.entries(FIELD_TYPE_LABELS).map(([value, label]) => ({
              label,
              value,
            }))}
          />
        )}
      </form.AppField>
      {typeDisabledHint ? <Text variant="muted">{typeDisabledHint}</Text> : null}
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
      <form.AppField name="filledBy">
        {(field) => (
          <field.SelectField
            id={`${idPrefix}-filled-by`}
            label="Filled in by"
            options={[
              { label: "Participant, when they register", value: "participant" },
              { label: "Admins only", value: "admin" },
            ]}
            description={
              field.state.value === "admin"
                ? "Hidden from the registration form and Ticket. Set it on each participant or by CSV import."
                : undefined
            }
          />
        )}
      </form.AppField>
      <form.Subscribe selector={(state) => state.values.filledBy}>
        {(filledBy) =>
          filledBy === "participant" ? (
            <form.AppField name="required">
              {(field) => <field.CheckboxField id={`${idPrefix}-required`} label="Required" />}
            </form.AppField>
          ) : null
        }
      </form.Subscribe>
    </Stack>
  );
}

type ParticipantField = FunctionReturnType<typeof api.participantFields.listForEvent>[number];

function FieldCard({
  field,
  showHasData,
  actions,
}: {
  field: ParticipantField;
  showHasData?: boolean;
  actions: ReactNode;
}) {
  return (
    <Card className="py-0">
      <CardContent className="flex items-center justify-between py-3">
        <Row gap={2}>
          <Text className="font-medium text-foreground">{field.label}</Text>
          <Badge variant="outline">{FIELD_TYPE_LABELS[field.type].toLowerCase()}</Badge>
          {field.filledBy === "admin" ? <Badge variant="secondary">admins only</Badge> : null}
          {field.required ? <Badge variant="secondary">required</Badge> : null}
          {showHasData && field.hasAnswers ? <Badge variant="secondary">has data</Badge> : null}
        </Row>
        {actions}
      </CardContent>
    </Card>
  );
}

function FieldCardSkeleton({ showRequiredBadge = false }: { showRequiredBadge?: boolean }) {
  return (
    <Card className="py-0">
      <CardContent className="flex items-center justify-between py-3">
        <Row gap={2}>
          <LineSkeleton className="text-sm font-medium w-36" />
          <Skeleton className="h-5 w-12 rounded-4xl" />
          {showRequiredBadge ? <Skeleton className="h-5 w-16 rounded-4xl" /> : null}
        </Row>
        <Row gap={1}>
          <Skeleton className="size-7 rounded-[min(var(--radius-md),12px)]" />
          <Skeleton className="size-7 rounded-[min(var(--radius-md),12px)]" />
        </Row>
      </CardContent>
    </Card>
  );
}

function ParticipantFieldsManagerSkeleton() {
  return (
    <Card>
      <CardHeader>
        <CardTitleSkeleton className="w-28" />
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <Row className="justify-between">
            <Stack gap={0}>
              <LineSkeleton className="text-sm leading-none font-medium w-36" />
              <LineSkeleton className="text-sm text-muted-foreground w-80 max-w-full" />
            </Stack>
            <Skeleton className="h-7 w-[5.75rem] shrink-0 rounded-[min(var(--radius-md),12px)]" />
          </Row>
          <Stack gap={2}>
            <FieldCardSkeleton showRequiredBadge />
            <FieldCardSkeleton />
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}

export function ParticipantFieldsManager({ eventId }: { eventId: Id<"events"> }) {
  const { data: fields } = useQuery(convexQuery(api.participantFields.listForEvent, { eventId }));

  const [showArchived, setShowArchived] = useState(false);

  if (fields === undefined) return <ParticipantFieldsManagerSkeleton />;

  const active = fields.filter((f) => f.archivedAt === undefined);
  const archived = fields.filter((f) => f.archivedAt !== undefined);
  const hasActiveFields = active.length > 0;
  const hasArchivedFields = archived.length > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Participant fields</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <Row className="justify-between">
            <Stack gap={0}>
              <Label>Active fields</Label>
              <Text variant="muted">
                Questions participants answer when they register, or details admins fill in.
              </Text>
            </Stack>
            <AddFieldDialog eventId={eventId} disabled={active.length >= MAX_PARTICIPANT_FIELDS} />
          </Row>

          {hasActiveFields ? (
            <Stack gap={2}>
              {active.map((field) => (
                <FieldCard
                  key={field._id}
                  field={field}
                  actions={
                    <Row gap={1}>
                      <EditFieldDialog field={field} />
                      <DeleteParticipantFieldDialog fieldId={field._id} fieldLabel={field.label}>
                        <Button variant="ghost" size="icon-sm">
                          <HugeiconsIcon icon={Delete02Icon} size={16} />
                        </Button>
                      </DeleteParticipantFieldDialog>
                    </Row>
                  }
                />
              ))}
            </Stack>
          ) : (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No participant fields yet</EmptyTitle>
                <EmptyDescription>
                  Add a field to collect extra details when participants register.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {hasArchivedFields ? (
            <Stack gap={2}>
              <Row className="justify-between">
                <Stack gap={0}>
                  <Label>Archived fields</Label>
                  <Text variant="muted">
                    <span className="tabular-nums">{archived.length}</span> archived field(s)
                  </Text>
                </Stack>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowArchived((show) => !show)}
                >
                  {showArchived ? "Hide archived" : "Show archived"}
                </Button>
              </Row>
              {showArchived
                ? archived.map((field) => (
                    <FieldCard
                      key={field._id}
                      field={field}
                      showHasData
                      actions={<RestoreFieldButton fieldId={field._id} />}
                    />
                  ))
                : null}
            </Stack>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            form.handleSubmit();
          }}
          className="grid gap-4"
        >
          <form.AppForm>
            <ParticipantFieldFormFields {...fieldFormProps} />
            <DialogFooter>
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
      </DialogContent>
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
          filledBy: parsed.filledBy,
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
          <HugeiconsIcon icon={Edit02Icon} size={16} />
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
          filledBy: parsed.filledBy,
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
          <HugeiconsIcon icon={Add01Icon} size={16} />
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
