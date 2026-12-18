import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";

/** Confirmation dialog wrapping a trigger that permanently deletes an Event, cancels open Checkouts, keeps payment records, and awaits `onDeleted` after success. */
export function DeleteEventDialog({
  eventId,
  onDeleted,
  children,
}: {
  eventId: Id<"events">;
  onDeleted?: () => void | Promise<void>;
  children: React.ReactElement;
}) {
  const remove = useMutation(api.events.lifecycle.remove);

  return (
    <ActionConfirmationDialog
      title="Delete event?"
      description="This permanently deletes the event and its registrations. Open checkouts are cancelled, and any payment that still arrives is refunded. Payment records are kept for recovery. Payments already completed are not automatically refunded. This cannot be undone."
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
