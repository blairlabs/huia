import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";

export function UndoCheckInDialog({
  ticketId,
  attendeeName,
  children,
}: {
  ticketId: Id<"tickets">;
  attendeeName: string;
  children: React.ReactElement;
}) {
  const undoCheckIn = useMutation(api.tickets.undoCheckIn);

  return (
    <ActionConfirmationDialog
      title="Undo check-in?"
      description={
        <>{attendeeName} will be marked as not checked in. You can check them in again later.</>
      }
      confirmLabel="Undo check-in"
      pendingLabel="Undoing…"
      onConfirm={async () => {
        await undoCheckIn({ ticketId });
      }}
    >
      {children}
    </ActionConfirmationDialog>
  );
}
