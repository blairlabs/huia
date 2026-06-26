import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { chunk } from "@/lib/chunk";
import { toastError } from "@/lib/toast";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

const BULK_ACTION_BATCH_SIZE = 100;

type RemoveManyRegistrations = (args: {
  registrationIds: Id<"registrations">[];
}) => Promise<unknown>;

async function removeRegistrationBatches(
  removeMany: RemoveManyRegistrations,
  registrationIds: Id<"registrations">[],
) {
  for (const batch of chunk(registrationIds, BULK_ACTION_BATCH_SIZE)) {
    await removeMany({ registrationIds: batch });
  }
}

function deletedMessage(count: number) {
  return count === 1 ? "Registration deleted" : `${count} registrations deleted`;
}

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
  const [pending, setPending] = useState(false);

  async function confirm() {
    setPending(true);
    try {
      await removeRegistrationBatches(removeMany, registrationIds);
      onOpenChange(false);
      onDeleted();
      toast.success(deletedMessage(registrationIds.length));
    } catch (err) {
      toastError(err, "Could not delete registrations");
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete {registrationIds.length} registration
            {registrationIds.length === 1 ? "" : "s"}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            This will permanently delete the selected registrations and tickets. This cannot be
            undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? "Deleting…" : "Delete registrations"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
