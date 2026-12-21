import { useConvex, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { BULK_ACTION_BATCH_SIZE, runBatched } from "@/lib/run-batched";
import { runClientEffect } from "@/lib/run-client-effect";
import { BulkDeleteDialog } from "@/components/bulk-delete-dialog";

/** Controlled dialog that deletes selected Waitlist Entries in batches, calling onDeleted when all finish and onPartial with the remaining ids when a later batch fails. */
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
  const convex = useConvex();
  const removeMany = useMutation(api.waitlist.removeMany);

  return (
    <BulkDeleteDialog
      count={entryIds.length}
      noun="waitlist entry"
      pluralNoun="waitlist entries"
      description="This will permanently delete the selected waitlist entries. This cannot be undone."
      confirmLabel="Delete entries"
      errorLabel="Could not delete waitlist entries"
      open={open}
      onOpenChange={onOpenChange}
      onDelete={() =>
        runClientEffect(
          runBatched(convex, entryIds, BULK_ACTION_BATCH_SIZE, (batch, auditBatchId) =>
            removeMany({ auditBatchId, entryIds: batch }),
          ),
        )
      }
      onDeleted={onDeleted}
      onPartial={onPartial}
    />
  );
}
