import { useCallback } from "react";
import { useConvex } from "convex/react";
import type { ConvexReactClient } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { DoorListPdfGenerationError } from "@/features/door-list/pdf/generate-door-list-pdf";
import { Clock, Effect, Match, Result } from "effect";
import { printPdfBlob } from "@/lib/print-pdf";
import type { DoorListPdfField } from "@/features/door-list/pdf/door-list-document";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { downloadBlob } from "@/lib/download";
import { formatDateTimeMinute, formatEventDates } from "@/lib/format";
import { toast } from "@/lib/toast";
import { fetchExportPages } from "@/lib/export-fetch";
import type { ExportFetchRefused } from "@/lib/export-fetch";
import { getUserErrorMessage } from "@/lib/errors";
import { runClientEffect } from "@/lib/run-client-effect";
import { liveCheckInSessions } from "@/shared/check-in-sessions";
import { doorListPdfFilename } from "@/shared/door-list";

const DOOR_LIST_PAGE_SIZE = 500;

/** Output action for a generated door list: print it or download the PDF. */
export type DoorListPrintOutput = "print" | "download";

type DoorListPrintTask = { kind: DoorListPrintOutput };

type DoorListRegistration = FunctionReturnType<
  typeof api.registrations.doorListPage
>["page"][number];

const doorListPdf = Effect.fnUntraced(function* (
  convex: ConvexReactClient,
  event: Doc<"events">,
  timeZone: string,
  { includeEmail, fields }: { includeEmail: boolean; fields: DoorListPdfField[] },
): Effect.fn.Return<Blob, ExportFetchRefused | DoorListPdfGenerationError> {
  const fieldIds = fields.map((field) => field._id);
  const participants: DoorListRegistration[] = [];

  yield* fetchExportPages(
    (paginationOpts) =>
      convex.query(api.registrations.doorListPage, {
        eventId: event._id,
        fieldIds,
        paginationOpts,
      }),
    DOOR_LIST_PAGE_SIZE,
    (page) => participants.push(...page),
  );

  const { generateDoorListPdfBlob } = yield* Effect.promise(
    () => import("@/features/door-list/pdf/generate-door-list-pdf"),
  );

  return yield* generateDoorListPdfBlob({
    eventName: event.name,
    eventDates: formatEventDates(event, timeZone),
    generatedAt: formatDateTimeMinute(yield* Clock.currentTimeMillis, timeZone),
    sessions: liveCheckInSessions(event.checkInSessions),
    fields,
    includeEmail,
    participants,
  });
});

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
          const handedOff = await runClientEffect(
            doorListPdf(convex, event, timeZone, { includeEmail, fields }).pipe(
              Effect.flatMap((blob) =>
                output === "download"
                  ? Effect.sync(() => downloadBlob(blob, doorListPdfFilename(event.name)))
                  : printPdfBlob(blob),
              ),
            ),
          );

          if (Result.isFailure(handedOff))
            return toast.error(
              Match.valueTags(handedOff.failure, {
                ExportFetchRefused: (refused) => getUserErrorMessage(refused.cause, fallback),
                BadgeFontError: () => fallback,
                PdfRendererError: () => fallback,
                PdfPrintError: () => fallback,
              }),
            );

          outcome = { ok: true };
        } catch {
          toast.error(fallback);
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
