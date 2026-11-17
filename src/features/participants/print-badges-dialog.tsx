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
import type { BadgeRegistration } from "@/features/printables/badge-template-config";
import type { BadgePrintOutput } from "@/features/printables/badge-print-output";
import type { BadgeBatch } from "@/features/printables/use-badge-print";

export function PrintBadgesDialog({
  eventId,
  registrations,
  open,
  onOpenChange,
  printBadges,
  batchOutput,
}: {
  eventId: Id<"events">;
  registrations: BadgeRegistration[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  printBadges: (batch: BadgeBatch, output: BadgePrintOutput) => Promise<void>;
  batchOutput: BadgePrintOutput | null;
}) {
  const count = registrations.length;
  const busy = batchOutput !== null;

  async function run(output: BadgePrintOutput) {
    await printBadges({ kind: "registrations", registrations }, output);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Print {count} {count === 1 ? "badge" : "badges"}
          </DialogTitle>
          <DialogDescription>
            Badges use this Event&apos;s saved Badge Template, or the default design if none is
            saved.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Button
            variant="link"
            className="h-auto p-0"
            render={<Link to="/dashboard/events/$event/printables" params={{ event: eventId }} />}
          >
            <PencilRulerIcon size={16} />
            Edit Badge Template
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
            <DownloadIcon size={16} />
            {batchOutput === "download" ? "Generating…" : "Download PDF"}
          </Button>
          <Button onClick={() => void run("print")} disabled={busy || count === 0}>
            <PrinterIcon size={16} />
            {batchOutput === "print" ? "Printing…" : "Print"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
