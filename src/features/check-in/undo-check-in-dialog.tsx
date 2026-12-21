import { useMutation } from "convex/react";
import { Result } from "effect";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { checkInMutation } from "@/features/check-in/check-in-mutation";
import { runClientEffect } from "@/lib/run-client-effect";

/** Context for undoing a Check-in in the active Check-in session; `expectedSessionId`, if supplied, must still be active, and `sessionName` is display-only. */
export type UndoCheckInTarget = {
  sessionName?: string;
  expectedSessionId?: string;
};

/** Confirm and undo a Ticket check-in in the active Check-in session; `target.expectedSessionId`, if supplied, must still be active, and `target.sessionName` is display-only. */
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
        const outcome = await runClientEffect(
          checkInMutation("undoCheckIn", () =>
            undoCheckIn({ ticketId, expectedSessionId: target.expectedSessionId }),
          ),
        );

        if (Result.isSuccess(outcome)) return;

        onOpenChange(false);
        throw outcome.failure.cause;
      }}
    />
  );
}
