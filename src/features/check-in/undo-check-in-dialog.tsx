import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";

export type UndoCheckInTarget = {
  sessionName?: string;
  expectedSessionId?: string;
};

export function UndoCheckInDialog({
  ticketId,
  attendeeName,
  target,
  open,
  onOpenChange,
}: {
  ticketId: Id<"tickets">;
  attendeeName: string;
  target: UndoCheckInTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const undoCheckIn = useMutation(api.tickets.undoCheckIn);

  return (
    <ActionConfirmationDialog
      open={open}
      onOpenChange={onOpenChange}
      title={target.sessionName ? `Undo check-in for ${target.sessionName}?` : "Undo check-in?"}
      description={
        target.sessionName ? (
          <>
            {attendeeName} will be marked as not checked in for {target.sessionName}. You can check
            them in again later.
          </>
        ) : (
          <>{attendeeName} will be marked as not checked in. You can check them in again later.</>
        )
      }
      confirmLabel="Undo check-in"
      pendingLabel="Undoing…"
      errorLabel="Could not undo check-in"
      onConfirm={async () => {
        try {
          await undoCheckIn({ ticketId, expectedSessionId: target.expectedSessionId });
        } catch (err) {
          onOpenChange(false);
          throw err;
        }
      }}
    />
  );
}
