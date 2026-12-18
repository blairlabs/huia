import { useRef } from "react";
import { PrinterIcon } from "lucide-react";
import type { Doc } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { useDoorListDialog } from "@/features/door-list/use-door-list-dialog";

/** Render the Print door list button only when the role can read participants, opening the door-list dialog. */
export function DoorListButton({ event }: { event: Doc<"events"> }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const doorList = useDoorListDialog(event, triggerRef);

  if (!doorList.available) return null;

  return (
    <>
      <Button
        ref={triggerRef}
        variant="outline"
        size="sm"
        disabled={doorList.disabled}
        onClick={doorList.open}
      >
        <PrinterIcon />
        Print door list
      </Button>
      {doorList.dialog}
    </>
  );
}
