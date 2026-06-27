import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { chunk } from "@/lib/chunk";
import { BulkDeleteDialog } from "@/components/dashboard/bulk-delete-dialog";

const BULK_ACTION_BATCH_SIZE = 100;

export function BulkDeleteParticipantsDialog({
  registrationIds,
  open,
  onOpenChange,
  onDeleted,
}: {
  registrationIds: Id<"registrations">[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const removeMany = useMutation(api.registrations.removeMany);

  return (
    <BulkDeleteDialog
      count={registrationIds.length}
      noun="registration"
      description="This will permanently delete the selected registrations and tickets. This cannot be undone."
      confirmLabel="Delete registrations"
      errorLabel="Could not delete registrations"
      open={open}
      onOpenChange={onOpenChange}
      onDelete={async () => {
        for (const batch of chunk(registrationIds, BULK_ACTION_BATCH_SIZE)) {
          await removeMany({ registrationIds: batch });
        }
      }}
      onDeleted={() => {
        onDeleted();
        const count = registrationIds.length;
        toast.success(count === 1 ? "Registration deleted" : `${count} registrations deleted`);
      }}
    />
  );
}
