import { useState } from "react";
import type { RefObject } from "react";
import { DownloadIcon, PrinterIcon } from "lucide-react";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { IconText } from "@/components/icon-text";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { useDoorListPrint } from "@/features/door-list/use-door-list-print";
import type { DoorListPrintOutput } from "@/features/door-list/use-door-list-print";
import type { ParticipantField } from "@/features/participants/participant-types";

/** Choose optional email and Participant Field columns, then print or download the Event's door-list PDF. */
export function DoorListDialog({
  event,
  fields,
  open,
  onOpenChange,
  returnFocus,
}: {
  event: Doc<"events">;
  fields: ParticipantField[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const { printDoorList, doorListOutput } = useDoorListPrint(event);
  const [includeEmail, setIncludeEmail] = useState(false);
  const [selectedFieldIds, setSelectedFieldIds] = useState<Id<"participantFields">[]>([]);
  const busy = doorListOutput !== null;
  const selectedIds = new Set(selectedFieldIds);
  const selectedFields = fields.filter((field) => selectedIds.has(field._id));

  function toggleField(fieldId: Id<"participantFields">, checked: boolean) {
    setSelectedFieldIds((current) =>
      checked ? [...current, fieldId] : current.filter((id) => id !== fieldId),
    );
  }

  async function run(output: DoorListPrintOutput) {
    const result = await printDoorList({ output, includeEmail, fields: selectedFields });

    if (result.ok) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogPopup className="sm:max-w-md" finalFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>Print door list</DialogTitle>
          <DialogDescription>
            A paper backup for checking people in if Huia or the venue network is unavailable.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Stack gap={4}>
            <Text as="h3" className="text-sm font-medium">
              Optional columns
            </Text>

            <div className="max-h-52 overflow-auto">
              <Stack gap={3}>
                <Label className="font-normal">
                  <IconText
                    icon={
                      <Checkbox
                        checked={includeEmail}
                        disabled={busy}
                        onCheckedChange={(checked) => setIncludeEmail(checked)}
                      />
                    }
                  >
                    Email address
                  </IconText>
                </Label>

                {fields.map((field) => (
                  <Label key={field._id} className="font-normal">
                    <IconText
                      icon={
                        <Checkbox
                          checked={selectedIds.has(field._id)}
                          disabled={busy}
                          onCheckedChange={(checked) => toggleField(field._id, checked)}
                        />
                      }
                    >
                      {field.label}
                    </IconText>
                  </Label>
                ))}
              </Stack>
            </div>
          </Stack>
        </DialogPanel>
        <DialogFooter>
          <DialogClose disabled={busy} render={<Button variant="ghost" />}>
            Cancel
          </DialogClose>
          <Button variant="outline" onClick={() => void run("download")} disabled={busy}>
            <DownloadIcon />
            {doorListOutput === "download" ? "Generating…" : "Download PDF"}
          </Button>
          <Button onClick={() => void run("print")} disabled={busy}>
            <PrinterIcon />
            {doorListOutput === "print" ? "Printing…" : "Print"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
