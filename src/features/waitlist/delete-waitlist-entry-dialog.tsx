import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";

type WaitlistEntry = Doc<"waitlistEntries">;

/** Controlled confirmation dialog that permanently deletes one Waitlist Entry and calls onDeleted on success. */
export function DeleteWaitlistEntryDialog({
  entry,
  open,
  onOpenChange,
  onDeleted,
}: {
  entry: WaitlistEntry;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const remove = useMutation(api.waitlist.remove);

  return (
    <ActionConfirmationDialog
      title="Delete waitlist entry?"
      description={
        <>This will permanently delete {entry.name}&apos;s waitlist entry. This cannot be undone.</>
      }
      confirmLabel="Delete entry"
      pendingLabel="Deleting…"
      confirmVariant="destructive"
      errorLabel="Could not delete waitlist entry"
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={async () => {
        await remove({ entryId: entry._id });
        onDeleted();
      }}
    />
  );
}
