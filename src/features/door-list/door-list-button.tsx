import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { PrinterIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { DoorListDialog } from "@/features/door-list/door-list-dialog";
import { useOrg } from "@/lib/use-org";

export function DoorListButton({ event }: { event: Doc<"events"> }) {
  const { can } = useOrg();
  const [open, setOpen] = useState(false);
  const [dialogKey, setDialogKey] = useState(0);
  const canPrintDoorList = can("participants:read");

  const { data: fields } = useQuery(
    convexQuery(
      api.participantFields.listForParticipantTable,
      canPrintDoorList ? { eventId: event._id } : "skip",
    ),
  );

  if (!canPrintDoorList) return null;

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={fields === undefined}
        onClick={() => {
          setDialogKey((current) => current + 1);
          setOpen(true);
        }}
      >
        <PrinterIcon />
        Print door list
      </Button>
      <DoorListDialog
        key={dialogKey}
        event={event}
        fields={fields ?? []}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
