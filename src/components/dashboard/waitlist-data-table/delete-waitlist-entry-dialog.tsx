import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { DeleteConfirmationDialog } from "@/components/dashboard/delete-confirmation-dialog";

type WaitlistEntry = Doc<"waitlistEntries">;

export function DeleteWaitlistEntryDialog({
  entry,
  open,
  onOpenChange,
}: {
  entry: WaitlistEntry;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const remove = useMutation(api.waitlist.remove);

  return (
    <DeleteConfirmationDialog
      title="Delete waitlist entry?"
      description={
        <>This will permanently delete {entry.name}&apos;s waitlist entry. This cannot be undone.</>
      }
      confirmLabel="Delete entry"
      errorLabel="Could not delete waitlist entry"
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={async () => {
        await remove({ entryId: entry._id });
      }}
    />
  );
}
