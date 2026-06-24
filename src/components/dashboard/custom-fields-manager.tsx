import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Delete02Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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

type FieldType = "text" | "textarea" | "select" | "checkbox";

export function CustomFieldsManager({ eventId }: { eventId: Id<"events"> }) {
  const fields = useQuery(api.participantFields.listForEvent, { eventId });
  const archive = useMutation(api.participantFields.archive);

  const active = (fields ?? []).filter((f) => f.archivedAt === undefined);

  return (
    <Stack gap={4}>
      <Row className="justify-between">
        <Stack gap={0}>
          <Label>Registration fields</Label>
          <Text variant="muted">Collect extra details from attendees at registration.</Text>
        </Stack>
        <AddFieldDialog eventId={eventId} />
      </Row>

      {active.length === 0 ? (
        <Text variant="muted">No custom fields yet.</Text>
      ) : (
        <Stack gap={2}>
          {active.map((field) => (
            <Card key={field._id} className="py-0">
              <CardContent className="flex items-center justify-between py-3">
                <Row gap={2}>
                  <span className="text-sm font-medium">{field.label}</span>
                  <Badge variant="outline">{field.type}</Badge>
                  {field.required ? <Badge variant="secondary">required</Badge> : null}
                </Row>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={async () => {
                    try {
                      await archive({ fieldId: field._id });
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Failed");
                    }
                  }}
                >
                  <HugeiconsIcon icon={Delete02Icon} size={16} />
                </Button>
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function AddFieldDialog({ eventId }: { eventId: Id<"events"> }) {
  const create = useMutation(api.participantFields.create);
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [type, setType] = useState<FieldType>("text");
  const [required, setRequired] = useState(false);
  const [optionsText, setOptionsText] = useState("");
  const [pending, setPending] = useState(false);

  async function submit() {
    if (!label.trim()) return;
    setPending(true);
    try {
      const options =
        type === "select"
          ? optionsText
              .split("\n")
              .map((o) => o.trim())
              .filter(Boolean)
          : undefined;
      await create({ eventId, label: label.trim(), type, required, options });
      setOpen(false);
      setLabel("");
      setType("text");
      setRequired(false);
      setOptionsText("");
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
        <Stack gap={4}>
          <Stack gap={2}>
            <Label htmlFor="field-label">Label</Label>
            <Input
              id="field-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Dietary requirements"
              autoFocus
            />
          </Stack>
          <Stack gap={2}>
            <Label htmlFor="field-type">Type</Label>
            <NativeSelect
              id="field-type"
              value={type}
              onChange={(e) => setType(e.target.value as FieldType)}
            >
              <NativeSelectOption value="text">Short text</NativeSelectOption>
              <NativeSelectOption value="textarea">Long text</NativeSelectOption>
              <NativeSelectOption value="select">Dropdown</NativeSelectOption>
              <NativeSelectOption value="checkbox">Checkbox</NativeSelectOption>
            </NativeSelect>
          </Stack>
          {type === "select" ? (
            <Stack gap={2}>
              <Label htmlFor="field-options">Options (one per line)</Label>
              <textarea
                id="field-options"
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
                className="min-h-24 rounded-md border p-2 text-sm"
              />
            </Stack>
          ) : null}
          <Row gap={2}>
            <Checkbox
              id="field-required"
              checked={required}
              onCheckedChange={(c) => setRequired(c)}
            />
            <Label htmlFor="field-required">Required</Label>
          </Row>
        </Stack>
        <DialogFooter>
          <Button onClick={submit} disabled={pending || !label.trim()}>
            {pending ? "Adding…" : "Add field"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
