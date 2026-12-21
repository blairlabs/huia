import { useConvex, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { BULK_ACTION_BATCH_SIZE, runBatched } from "@/lib/run-batched";
import { runClientEffect } from "@/lib/run-client-effect";
import { BulkDeleteDialog } from "@/components/bulk-delete-dialog";

/** Confirm deletion of the selected Registrations in batches, reporting full completion or the remaining IDs after a partial failure. */
export function BulkDeleteParticipantsDialog({
  registrationIds,
  open,
  onOpenChange,
  onDeleted,
  onPartial,
}: {
  registrationIds: Id<"registrations">[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
  onPartial: (remainingIds: Id<"registrations">[]) => void;
}) {
  const convex = useConvex();
  const removeMany = useMutation(api.registrations.removeMany);

  return (
    <BulkDeleteDialog
      count={registrationIds.length}
      noun="participant"
      description="This will permanently delete the selected participants' registrations and tickets. This cannot be undone."
      confirmLabel="Delete participants"
      errorLabel="Could not delete participants"
      open={open}
      onOpenChange={onOpenChange}
      onDelete={() =>
        runClientEffect(
          runBatched(convex, registrationIds, BULK_ACTION_BATCH_SIZE, (batch, auditBatchId) =>
            removeMany({ auditBatchId, registrationIds: batch }),
          ),
        )
      }
      onDeleted={onDeleted}
      onPartial={onPartial}
    />
  );
}
