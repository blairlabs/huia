import { Link } from "@tanstack/react-router";
import { DownloadIcon, PencilRulerIcon, PrinterIcon } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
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
import type { BadgePrintOutput } from "@/features/badges/badge-print-output";
import type { BadgeBatch, BadgePrintOutcome } from "@/features/badges/use-badge-print";

/** Confirm printing or downloading Badges for the selected Registrations, closing only after successful handoff to the browser. */
export function PrintBadgesDialog({
  eventId,
  registrationIds,
  open,
  onOpenChange,
  printBadges,
  batchOutput,
  busy,
}: {
  eventId: Id<"events">;
  registrationIds: Id<"registrations">[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  printBadges: (batch: BadgeBatch, output: BadgePrintOutput) => Promise<BadgePrintOutcome>;
  batchOutput: BadgePrintOutput | null;
  busy: boolean;
}) {
  const count = registrationIds.length;

  async function run(output: BadgePrintOutput) {
    const result = await printBadges({ kind: "selected", registrationIds }, output);

    if (result.ok) onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Print {count} {count === 1 ? "badge" : "badges"}
          </DialogTitle>
          <DialogDescription>
            Badges use this event&apos;s saved badge template, or the default design if none is
            saved.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Button
            variant="link"
            className="h-auto p-0"
            render={<Link to="/dashboard/events/$event/badges" params={{ event: eventId }} />}
          >
            <PencilRulerIcon />
            Edit badge template
          </Button>
        </DialogPanel>
        <DialogFooter>
          <DialogClose disabled={busy} render={<Button variant="ghost" />}>
            Cancel
          </DialogClose>
          <Button
            variant="outline"
            onClick={() => void run("download")}
            disabled={busy || count === 0}
          >
            <DownloadIcon />
            {batchOutput === "download" ? "Generating…" : "Download PDF"}
          </Button>
          <Button onClick={() => void run("print")} disabled={busy || count === 0}>
            <PrinterIcon />
            {batchOutput === "print" ? "Printing…" : "Print"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
