import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Copy01Icon, Delete02Icon, Edit02Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { FormDialog } from "@/components/form-dialog";
import { useAppFormContext } from "@/components/forms/form";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { RowActionsMenu } from "@/components/row-actions-menu";
import { defaultConfigForKind } from "@/features/printables/printable-types";
import { MAX_PRINTABLE_NAME_LENGTH } from "@/shared/badge-config";
import {
  PRINTABLE_KIND_LABELS,
  PRINTABLE_KINDS,
  type PrintableKind,
} from "@/shared/printable-kinds";

type PrintableSummary = FunctionReturnType<typeof api.printables.listTemplates>[number];

type NameDialog =
  | { mode: "rename"; template: PrintableSummary }
  | { mode: "duplicate"; template: PrintableSummary };

const nameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(MAX_PRINTABLE_NAME_LENGTH, `Use at most ${MAX_PRINTABLE_NAME_LENGTH} characters`);

const newPrintableSchema = z.object({
  name: nameSchema,
  kind: z.enum(PRINTABLE_KINDS),
});

type NewPrintableValues = { name: string; kind: PrintableKind };

const NEW_PRINTABLE_DEFAULTS: NewPrintableValues = { name: "", kind: "badge" };

const KIND_OPTIONS = PRINTABLE_KINDS.map((kind) => ({
  label: PRINTABLE_KIND_LABELS[kind],
  value: kind,
}));

export function PrintablesList({
  eventId,
  ids,
}: {
  eventId: Id<"events">;
  ids: string | undefined;
}) {
  const { data: templates } = useQuery(convexQuery(api.printables.listTemplates, { eventId }));
  const createTemplate = useMutation(api.printables.createTemplate);
  const renameTemplate = useMutation(api.printables.renameTemplate);
  const duplicateTemplate = useMutation(api.printables.duplicateTemplate);
  const deleteTemplate = useMutation(api.printables.deleteTemplate);
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [nameDialog, setNameDialog] = useState<NameDialog | null>(null);
  const [deleting, setDeleting] = useState<PrintableSummary | null>(null);

  return (
    <Stack gap={6}>
      <Row className="justify-between gap-4">
        <Stack gap={1}>
          <Text variant="title">Printables</Text>
          <Text variant="muted">
            Design badges, placards and table tents, printed one per participant.
          </Text>
        </Stack>
        <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
          <HugeiconsIcon icon={Add01Icon} size={16} />
          New printable
        </Button>
      </Row>

      {templates === undefined ? (
        <Stack gap={2}>
          {Array.from({ length: 2 }, (_, i) => (
            <Skeleton key={`printable-${i}`} className="h-14 w-full rounded-xl" />
          ))}
        </Stack>
      ) : templates.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No printables yet</EmptyTitle>
            <EmptyDescription>
              Create a badge, placard or table tent to print for your participants.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Stack gap={2}>
          {templates.map((template) => (
            <Card key={template._id} className="py-0">
              <CardContent className="flex items-center justify-between gap-3 py-3">
                <Row gap={2} className="min-w-0">
                  <Link
                    to="/dashboard/events/$event/printables/$template"
                    params={{ event: eventId, template: template._id }}
                    search={{ ids }}
                    className="truncate font-medium text-foreground hover:underline"
                  >
                    {template.name}
                  </Link>
                  <Badge variant="outline">{PRINTABLE_KIND_LABELS[template.kind]}</Badge>
                </Row>
                <RowActionsMenu
                  actions={[
                    {
                      label: "Rename",
                      icon: Edit02Icon,
                      onClick: () => setNameDialog({ mode: "rename", template }),
                    },
                    {
                      label: "Duplicate",
                      icon: Copy01Icon,
                      onClick: () => setNameDialog({ mode: "duplicate", template }),
                    },
                    {
                      label: "Delete",
                      icon: Delete02Icon,
                      destructive: true,
                      onClick: () => setDeleting(template),
                    },
                  ]}
                />
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}

      <FormDialog<NewPrintableValues>
        open={creating}
        onOpenChange={setCreating}
        title="New printable"
        submitLabel="Create printable"
        pendingLabel="Creating…"
        errorLabel="Could not create printable"
        defaultValues={NEW_PRINTABLE_DEFAULTS}
        validators={{ onSubmit: newPrintableSchema }}
        onSubmit={async ({ value }) => {
          const parsed = newPrintableSchema.parse(value);

          const templateId = await createTemplate({
            eventId,
            name: parsed.name,
            ...defaultConfigForKind(parsed.kind),
          });

          await navigate({
            to: "/dashboard/events/$event/printables/$template",
            params: { event: eventId, template: templateId },
            search: { ids },
          });
        }}
      >
        <NewPrintableFields />
      </FormDialog>

      <FormDialog<{ name: string }>
        open={nameDialog !== null}
        onOpenChange={(open) => {
          if (!open) setNameDialog(null);
        }}
        title={nameDialog?.mode === "duplicate" ? "Duplicate printable" : "Rename printable"}
        submitLabel={nameDialog?.mode === "duplicate" ? "Duplicate" : "Save"}
        pendingLabel={nameDialog?.mode === "duplicate" ? "Duplicating…" : "Saving…"}
        errorLabel={
          nameDialog?.mode === "duplicate"
            ? "Could not duplicate printable"
            : "Could not rename printable"
        }
        defaultValues={{ name: "" }}
        getDefaultValues={() => ({
          name:
            nameDialog?.mode === "duplicate"
              ? `${nameDialog.template.name} copy`
              : (nameDialog?.template.name ?? ""),
        })}
        validators={{ onSubmit: z.object({ name: nameSchema }) }}
        onSubmit={async ({ value }) => {
          if (!nameDialog) return;
          const name = nameSchema.parse(value.name);
          const templateId = nameDialog.template._id;

          if (nameDialog.mode === "duplicate") await duplicateTemplate({ templateId, name });
          else await renameTemplate({ templateId, name });
        }}
      >
        <NameField />
      </FormDialog>

      <ActionConfirmationDialog
        title="Delete printable?"
        description={
          <>
            This will permanently delete {deleting?.name ?? "this printable"}. This cannot be
            undone.
          </>
        }
        confirmLabel="Delete printable"
        pendingLabel="Deleting…"
        confirmVariant="destructive"
        errorLabel="Could not delete printable"
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        onConfirm={async () => {
          if (deleting) await deleteTemplate({ templateId: deleting._id });
        }}
      />
    </Stack>
  );
}

function NewPrintableFields() {
  const form = useAppFormContext({ defaultValues: NEW_PRINTABLE_DEFAULTS });

  return (
    <>
      <form.AppField name="name">
        {(field) => (
          <field.TextField
            id="printable-name"
            label="Name"
            placeholder="Delegate placards"
            required
            autoFocus
          />
        )}
      </form.AppField>
      <form.AppField name="kind">
        {(field) => <field.SelectField id="printable-kind" label="Kind" options={KIND_OPTIONS} />}
      </form.AppField>
    </>
  );
}

function NameField() {
  const form = useAppFormContext({ defaultValues: { name: "" } });

  return (
    <form.AppField name="name">
      {(field) => <field.TextField id="printable-rename" label="Name" required autoFocus />}
    </form.AppField>
  );
}
