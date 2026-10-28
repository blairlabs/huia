import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { BULK_ACTION_BATCH_SIZE, runBatched } from "@/lib/run-batched";
import { BulkDeleteDialog } from "@/components/dashboard/bulk-delete-dialog";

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
        runBatched(registrationIds, BULK_ACTION_BATCH_SIZE, (batch) =>
          removeMany({ registrationIds: batch }),
        )
      }
      onDeleted={() => {
        onDeleted();
        const count = registrationIds.length;
        toast.success(count === 1 ? "Participant deleted" : `${count} participants deleted`);
      }}
      onPartial={onPartial}
    />
  );
}
