import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { BULK_ACTION_BATCH_SIZE, runBatched } from "@/lib/run-batched";
import { BulkDeleteDialog } from "@/components/dashboard/bulk-delete-dialog";

export function BulkDeleteWaitlistEntriesDialog({
  entryIds,
  open,
  onOpenChange,
  onDeleted,
  onPartial,
}: {
  entryIds: Id<"waitlistEntries">[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
  onPartial: (remainingIds: Id<"waitlistEntries">[]) => void;
}) {
  const removeMany = useMutation(api.waitlist.removeMany);

  return (
    <BulkDeleteDialog
      count={entryIds.length}
      noun="waitlist entry"
      description="This will permanently delete the selected waitlist entries. This cannot be undone."
      confirmLabel="Delete entries"
      errorLabel="Could not delete waitlist entries"
      open={open}
      onOpenChange={onOpenChange}
      onDelete={() =>
        runBatched(entryIds, BULK_ACTION_BATCH_SIZE, (batch) =>
          removeMany({ entryIds: batch }),
        )
      }
      onDeleted={() => {
        onDeleted();
        const count = entryIds.length;
        toast.success(
          count === 1 ? "Waitlist entry deleted" : `${count} waitlist entries deleted`,
        );
      }}
      onPartial={onPartial}
    />
  );
}
