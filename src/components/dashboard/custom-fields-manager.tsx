import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Delete02Icon, Edit02Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { DeleteCustomFieldDialog } from "@/components/dashboard/delete-custom-field-dialog";

type FieldType = "text" | "textarea" | "select" | "checkbox";

type FieldFormState = {
  label: string;
  type: FieldType;
  required: boolean;
  optionsText: string;
};

function parseSelectOptions(type: FieldType, optionsText: string) {
  if (type !== "select") return undefined;
  return optionsText
    .split("\n")
    .map((o) => o.trim())
    .filter(Boolean);
}

function FieldFormFields({
  idPrefix,
  label,
  type,
  required,
  optionsText,
  typeDisabled,
  typeDisabledHint,
  labelPlaceholder,
  onLabelChange,
  onTypeChange,
  onRequiredChange,
  onOptionsTextChange,
}: FieldFormState & {
  idPrefix: string;
  typeDisabled?: boolean;
  typeDisabledHint?: string;
  labelPlaceholder?: string;
  onLabelChange: (value: string) => void;
  onTypeChange: (value: FieldType) => void;
  onRequiredChange: (value: boolean) => void;
  onOptionsTextChange: (value: string) => void;
}) {
  return (
    <Stack gap={4}>
      <Stack gap={2}>
        <Label htmlFor={`${idPrefix}-label`}>Label</Label>
        <Input
          id={`${idPrefix}-label`}
          value={label}
          onChange={(e) => onLabelChange(e.target.value)}
          placeholder={labelPlaceholder}
          autoFocus
        />
      </Stack>
      <Stack gap={2}>
        <Label htmlFor={`${idPrefix}-type`}>Type</Label>
        <NativeSelect
          id={`${idPrefix}-type`}
          value={type}
          onChange={(e) => onTypeChange(e.target.value as FieldType)}
          disabled={typeDisabled}
        >
          <NativeSelectOption value="text">Short text</NativeSelectOption>
          <NativeSelectOption value="textarea">Long text</NativeSelectOption>
          <NativeSelectOption value="select">Dropdown</NativeSelectOption>
          <NativeSelectOption value="checkbox">Checkbox</NativeSelectOption>
        </NativeSelect>
        {typeDisabledHint ? <Text variant="muted">{typeDisabledHint}</Text> : null}
      </Stack>
      {type === "select" ? (
        <Stack gap={2}>
          <Label htmlFor={`${idPrefix}-options`}>Options (one per line)</Label>
          <textarea
            id={`${idPrefix}-options`}
            value={optionsText}
            onChange={(e) => onOptionsTextChange(e.target.value)}
            className="min-h-24 rounded-md border p-2 text-sm"
          />
        </Stack>
      ) : null}
      <Row gap={2}>
        <Checkbox
          id={`${idPrefix}-required`}
          checked={required}
          onCheckedChange={(c) => onRequiredChange(c)}
        />
        <Label htmlFor={`${idPrefix}-required`}>Required</Label>
      </Row>
    </Stack>
  );
}

export function CustomFieldsManager({ eventId }: { eventId: Id<"events"> }) {
  const fields = useQuery(api.participantFields.listForEvent, { eventId });
  const [showArchived, setShowArchived] = useState(false);

  const active = (fields ?? []).filter((f) => f.archivedAt === undefined);
  const archived = (fields ?? []).filter((f) => f.archivedAt !== undefined);
  const hasActiveFields = active.length > 0;
  const hasArchivedFields = archived.length > 0;

  return (
    <Stack gap={4}>
      <Row className="justify-between">
        <Stack gap={0}>
          <Label>Registration fields</Label>
          <Text variant="muted">Collect extra details from attendees at registration.</Text>
        </Stack>
        <AddFieldDialog eventId={eventId} />
      </Row>

      {hasActiveFields ? (
        <Stack gap={2}>
          {active.map((field) => (
            <Card key={field._id} className="py-0">
              <CardContent className="flex items-center justify-between py-3">
                <Row gap={2}>
                  <span className="text-sm font-medium">{field.label}</span>
                  <Badge variant="outline">{field.type}</Badge>
                  {field.required ? <Badge variant="secondary">required</Badge> : null}
                </Row>
                <Row gap={1}>
                  <EditFieldDialog field={field} />
                  <DeleteCustomFieldDialog fieldId={field._id} fieldLabel={field.label}>
                    <Button variant="ghost" size="icon-sm">
                      <HugeiconsIcon icon={Delete02Icon} size={16} />
                    </Button>
                  </DeleteCustomFieldDialog>
                </Row>
              </CardContent>
            </Card>
          ))}
        </Stack>
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No custom fields yet</EmptyTitle>
            <EmptyDescription>
              Add a registration field to collect extra details from attendees.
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
            <Button variant="outline" size="sm" onClick={() => setShowArchived((show) => !show)}>
              {showArchived ? "Hide archived" : "Show archived"}
            </Button>
          </Row>
          {showArchived
            ? archived.map((field) => (
                <Card key={field._id} className="py-0">
                  <CardContent className="flex items-center justify-between py-3">
                    <Row gap={2}>
                      <span className="text-sm font-medium">{field.label}</span>
                      <Badge variant="outline">{field.type}</Badge>
                      {field.required ? <Badge variant="secondary">required</Badge> : null}
                      {field.hasAnswers ? <Badge variant="secondary">has data</Badge> : null}
                    </Row>
                    <RestoreFieldButton fieldId={field._id} />
                  </CardContent>
                </Card>
              ))
            : null}
        </Stack>
      ) : null}
    </Stack>
  );
}

type ParticipantField = FunctionReturnType<typeof api.participantFields.listForEvent>[number];

function EditFieldDialog({ field }: { field: ParticipantField }) {
  const update = useMutation(api.participantFields.update);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FieldFormState>(() => ({
    label: field.label,
    type: field.type,
    required: field.required,
    optionsText: (field.options ?? []).join("\n"),
  }));
  const [pending, setPending] = useState(false);

  function reset() {
    setForm({
      label: field.label,
      type: field.type,
      required: field.required,
      optionsText: (field.options ?? []).join("\n"),
    });
  }

  async function submit() {
    if (!form.label.trim()) return;
    setPending(true);
    try {
      await update({
        fieldId: field._id,
        label: form.label.trim(),
        type: field.hasAnswers ? undefined : form.type,
        required: form.required,
        options: parseSelectOptions(form.type, form.optionsText),
      });
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger
        render={
          <Button variant="ghost" size="icon-sm" title="Edit field">
            <HugeiconsIcon icon={Edit02Icon} size={16} />
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit registration field</DialogTitle>
        </DialogHeader>
        <FieldFormFields
          idPrefix={`edit-field-${field._id}`}
          {...form}
          typeDisabled={field.hasAnswers}
          typeDisabledHint={
            field.hasAnswers ? "Type cannot be changed after answers exist." : undefined
          }
          onLabelChange={(label) => setForm((current) => ({ ...current, label }))}
          onTypeChange={(type) => setForm((current) => ({ ...current, type }))}
          onRequiredChange={(required) => setForm((current) => ({ ...current, required }))}
          onOptionsTextChange={(optionsText) => setForm((current) => ({ ...current, optionsText }))}
        />
        <DialogFooter>
          <Button onClick={submit} disabled={pending || !form.label.trim()}>
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
      toast.error(err instanceof Error ? err.message : "Could not restore field");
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

function AddFieldDialog({ eventId }: { eventId: Id<"events"> }) {
  const create = useMutation(api.participantFields.create);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FieldFormState>({
    label: "",
    type: "text",
    required: false,
    optionsText: "",
  });
  const [pending, setPending] = useState(false);

  async function submit() {
    if (!form.label.trim()) return;
    setPending(true);
    try {
      await create({
        eventId,
        label: form.label.trim(),
        type: form.type,
        required: form.required,
        options: parseSelectOptions(form.type, form.optionsText),
      });
      setOpen(false);
      setForm({ label: "", type: "text", required: false, optionsText: "" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm">
            <HugeiconsIcon icon={Add01Icon} size={16} />
            Add field
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add registration field</DialogTitle>
        </DialogHeader>
        <FieldFormFields
          idPrefix="field"
          {...form}
          labelPlaceholder="Dietary requirements"
          onLabelChange={(label) => setForm((current) => ({ ...current, label }))}
          onTypeChange={(type) => setForm((current) => ({ ...current, type }))}
          onRequiredChange={(required) => setForm((current) => ({ ...current, required }))}
          onOptionsTextChange={(optionsText) => setForm((current) => ({ ...current, optionsText }))}
        />
        <DialogFooter>
          <Button onClick={submit} disabled={pending || !form.label.trim()}>
            {pending ? "Adding…" : "Add field"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
