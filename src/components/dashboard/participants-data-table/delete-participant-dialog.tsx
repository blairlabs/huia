import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { DeleteConfirmationDialog } from "@/components/dashboard/delete-confirmation-dialog";
import type { Registration } from "./types";

export function DeleteParticipantDialog({
  reg,
  open,
  onOpenChange,
}: {
  reg: Registration;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const remove = useMutation(api.registrations.remove);

  return (
    <DeleteConfirmationDialog
      title="Delete registration?"
      description={
        <>
          This will permanently delete {reg.attendeeName}&apos;s registration and ticket. This
          cannot be undone.
        </>
      }
      confirmLabel="Delete registration"
      errorLabel="Could not delete registration"
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={async () => {
        await remove({ registrationId: reg._id });
      }}
    />
  );
}
