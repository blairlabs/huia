import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import type { Registration } from "@/features/participants/participant-types";

export function DeleteParticipantDialog({
  reg,
  open,
  onOpenChange,
  onDeleted,
}: {
  reg: Registration;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const remove = useMutation(api.registrations.remove);

  return (
    <ActionConfirmationDialog
      title="Delete participant?"
      description={
        <>
          This will permanently delete {reg.attendeeName}&apos;s registration and ticket. This
          cannot be undone.
        </>
      }
      confirmLabel="Delete participant"
      pendingLabel="Deleting…"
      confirmVariant="destructive"
      errorLabel="Could not delete participant"
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={async () => {
        await remove({ registrationId: reg._id });
        onDeleted();
      }}
    />
  );
}
