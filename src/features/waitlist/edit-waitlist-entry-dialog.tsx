import { useMutation } from "convex/react";
import { toast } from "@/lib/toast";
import type { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { FormDialog } from "@/components/form-dialog";
import { useAppFormContext } from "@/components/forms/form";
import { personSchema } from "@/shared/person";
import { parseValidated } from "@/lib/schema-validator";

type WaitlistEntry = Doc<"waitlistEntries">;

type EditWaitlistFormValues = z.input<typeof personSchema>;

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

/** Controlled dialog that edits a Waitlist Entry's name and email, validating them as a person and showing a success toast on save. */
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
      errorLabel="Could not update waitlist entry. Try again."
      defaultValues={defaultValues(entry)}
      getDefaultValues={() => defaultValues(entry)}
      validators={{ onSubmit: personSchema }}
      onSubmit={async ({ value }) => {
        const parsed = parseValidated(personSchema, value);
        await update({ entryId: entry._id, name: parsed.name, email: parsed.email });
        toast.success("Waitlist entry updated");
      }}
    >
      <EditWaitlistFields />
    </FormDialog>
  );
}
