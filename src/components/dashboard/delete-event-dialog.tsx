import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";

export function DeleteEventDialog({
  eventId,
  onDeleted,
  children,
}: {
  eventId: Id<"events">;
  onDeleted?: () => void | Promise<void>;
  children: React.ReactElement;
}) {
  const remove = useMutation(api.events.remove);

  return (
    <ActionConfirmationDialog
      title="Delete event?"
      description="This will permanently delete this event and all its registrations. This cannot be undone."
      confirmLabel="Delete event"
      pendingLabel="Deleting…"
      errorLabel="Could not delete"
      confirmVariant="destructive"
      onConfirm={async () => {
        await remove({ eventId });
        await onDeleted?.();
      }}
    >
      {children}
    </ActionConfirmationDialog>
  );
}
