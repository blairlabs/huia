import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DeleteConfirmationDialog } from "@/components/dashboard/delete-confirmation-dialog";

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
    <DeleteConfirmationDialog
      title="Delete event?"
      description="This will permanently delete this event and all its registrations. This cannot be undone."
      confirmLabel="Delete event"
      onConfirm={async () => {
        await remove({ eventId });
        await onDeleted?.();
      }}
    >
      {children}
    </DeleteConfirmationDialog>
  );
}
