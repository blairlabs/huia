import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { FormDialog } from "@/components/dashboard/form-dialog";
import { useAppFormContext } from "@/components/forms/form";

type WaitlistEntry = Doc<"waitlistEntries">;

const editSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z
    .string()
    .trim()
    .pipe(z.email("A valid email is required"))
    .transform((email) => email.toLowerCase()),
});

type EditWaitlistFormValues = z.input<typeof editSchema>;

function defaultValues(entry: WaitlistEntry): EditWaitlistFormValues {
  return { name: entry.name, email: entry.email };
}

function EditWaitlistFields() {
  const form = useAppFormContext({
    defaultValues: { name: "", email: "" } satisfies EditWaitlistFormValues,
  });

  return (
    <>
      <form.AppField name="name">
        {(field) => <field.TextField label="Name" required />}
      </form.AppField>
      <form.AppField name="email">
        {(field) => <field.TextField label="Email" type="email" required />}
      </form.AppField>
    </>
  );
}

export function EditWaitlistEntryDialog({
  entry,
  open,
  onOpenChange,
}: {
  entry: WaitlistEntry;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const update = useMutation(api.waitlist.update);

  return (
    <FormDialog<EditWaitlistFormValues>
      open={open}
      onOpenChange={onOpenChange}
      title="Edit waitlist entry"
      submitLabel="Save changes"
      pendingLabel="Saving…"
      errorLabel="Could not update waitlist entry"
      defaultValues={defaultValues(entry)}
      getDefaultValues={() => defaultValues(entry)}
      validators={{ onSubmit: editSchema }}
      onSubmit={async ({ value }) => {
        const parsed = editSchema.parse(value);
        await update({ entryId: entry._id, name: parsed.name, email: parsed.email });
        toast.success("Waitlist entry updated");
      }}
    >
      <EditWaitlistFields />
    </FormDialog>
  );
}
