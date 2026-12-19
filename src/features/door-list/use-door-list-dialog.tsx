import { useState } from "react";
import type { RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { DoorListDialog } from "@/features/door-list/door-list-dialog";
import { useOrg } from "@/lib/use-org";

/** Manage an Event's door-list dialog, exposing role-gated availability, a loading-disabled flag, an open action, and the dialog element. */
export function useDoorListDialog(
  event: Doc<"events">,
  returnFocus: RefObject<HTMLButtonElement | null>,
) {
  const { can } = useOrg();
  const [open, setOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const available = can("participants:read");

  const { data: fields } = useQuery(
    convexQuery(
      api.participantFields.listForParticipantTable,
      available ? { eventId: event._id } : "skip",
    ),
  );

  return {
    available,
    disabled: fields === undefined,
    open: () => {
      setDialogKey((current) => current + 1);
      setOpen(true);
    },
    dialog: available ? (
      <DoorListDialog
        key={dialogKey}
        event={event}
        fields={fields ?? []}
        open={open}
        onOpenChange={setOpen}
        returnFocus={returnFocus}
      />
    ) : null,
  };
}
