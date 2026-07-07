import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useAppForm } from "@/components/forms/form";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Stack } from "@/components/layout";
import { toastError } from "@/lib/toast";

type WaitlistEntry = Doc<"waitlistEntries">;

const editSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z
    .string()
    .trim()
    .email("A valid email is required")
    .transform((email) => email.toLowerCase()),
});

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
  const form = useAppForm({
    defaultValues: { name: entry.name, email: entry.email },
    validators: { onSubmit: editSchema },
    onSubmit: async ({ value }) => {
      const parsed = editSchema.parse(value);
      try {
        await update({ entryId: entry._id, name: parsed.name, email: parsed.email });
        toast.success("Waitlist entry updated");
        onOpenChange(false);
      } catch (err) {
        toastError(err, "Could not update waitlist entry");
      }
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit waitlist entry</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
        >
          <Stack gap={4}>
            <form.AppField name="name">
              {(field) => <field.TextField label="Name" required />}
            </form.AppField>
            <form.AppField name="email">
              {(field) => <field.TextField label="Email" type="email" required />}
            </form.AppField>
            <form.AppForm>
              <DialogFooter>
                <form.SubmitButton pendingLabel="Saving…">Save changes</form.SubmitButton>
              </DialogFooter>
            </form.AppForm>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
