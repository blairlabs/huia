import { useCallback } from "react";
import { useConvex } from "convex/react";
import type { FunctionReturnType, PaginationResult } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { Result } from "effect";
import { printPdfBlob } from "@/lib/print-pdf";
import type { DoorListPdfField } from "@/features/door-list/pdf/door-list-document";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { downloadBlob } from "@/lib/download";
import { formatDateTimeMinute, formatEventDates } from "@/lib/format";
import { toast, toastError } from "@/lib/toast";
import { liveCheckInSessions } from "@/shared/check-in-sessions";
import { doorListPdfFilename } from "@/shared/door-list";

const DOOR_LIST_PAGE_SIZE = 500;

/** Output action for a generated door list: print it or download the PDF. */
export type DoorListPrintOutput = "print" | "download";

type DoorListPrintTask = { kind: DoorListPrintOutput };

type DoorListRegistration = FunctionReturnType<
  typeof api.registrations.doorListPage
>["page"][number];

/** Generate and print or download an Event's door-list PDF from all pages of Participants, using only live Check-in sessions and skipping requests while a run is in progress. */
export function useDoorListPrint(event: Doc<"events">) {
  const convex = useConvex();
  const timeZone = useOrgTimeZone();
  const { state, run } = useExclusiveTask<DoorListPrintTask>();

  const printDoorList = useCallback(
    async ({
      output,
      includeEmail,
      fields,
    }: {
      output: DoorListPrintOutput;
      includeEmail: boolean;
      fields: DoorListPdfField[];
    }): Promise<{ ok: true } | { ok: false }> => {
      let outcome: { ok: true } | { ok: false } = { ok: false };

      const fallback =
        output === "download"
          ? "Could not generate door list. Try again."
          : "Could not print door list. Try again.";

      await run({ kind: output }, async () => {
        try {
          const fieldIds = fields.map((field) => field._id);
          const participants: DoorListRegistration[] = [];
          let cursor: string | null = null;
          let isDone = false;

          while (!isDone) {
            const result: PaginationResult<DoorListRegistration> = await convex.query(
              api.registrations.doorListPage,
              {
                eventId: event._id,
                fieldIds,
                paginationOpts: { numItems: DOOR_LIST_PAGE_SIZE, cursor },
              },
            );

            participants.push(...result.page);
            cursor = result.continueCursor;
            isDone = result.isDone;
          }

          const { generateDoorListPdfBlob } =
            await import("@/features/door-list/pdf/generate-door-list-pdf");

          const blobResult = await generateDoorListPdfBlob({
            eventName: event.name,
            eventDates: formatEventDates(event, timeZone),
            generatedAt: formatDateTimeMinute(Date.now(), timeZone),
            sessions: liveCheckInSessions(event.checkInSessions),
            fields,
            includeEmail,
            participants,
          });

          if (Result.isFailure(blobResult)) return toast.error(fallback);

          if (output === "download")
            downloadBlob(blobResult.success, doorListPdfFilename(event.name));
          else printPdfBlob(blobResult.success);
          outcome = { ok: true };
        } catch (cause) {
          toastError(cause, fallback);
        }
      });

      return outcome;
    },
    [convex, event, run, timeZone],
  );

  return {
    printDoorList,
    doorListOutput: state.kind === "idle" ? null : state.kind,
  };
}
