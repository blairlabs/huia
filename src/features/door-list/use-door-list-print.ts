import { useCallback } from "react";
import { useConvex } from "convex/react";
import type { ConvexReactClient } from "convex/react";
import type { FunctionReturnType, PaginationResult } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { PdfRendererError } from "@/lib/pdf-renderer";
import { Data, Effect, Match, Result } from "effect";
import { printPdfBlob } from "@/lib/print-pdf";
import type { DoorListPdfField } from "@/features/door-list/pdf/door-list-document";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { downloadBlob } from "@/lib/download";
import { formatDateTimeMinute, formatEventDates } from "@/lib/format";
import { toast } from "@/lib/toast";
import { tryConvexCall } from "@/lib/convex-refusal";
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

/** Convex refused a door-list page with a user-facing error. */
class DoorListPageRefused extends Data.TaggedError("DoorListPageRefused")<{
  readonly operation: "loadDoorListPage";
  readonly reason: "ConvexRefused";
  readonly eventId: Id<"events">;
  readonly cause: unknown;
}> {}

function queryDoorListPage(
  convex: ConvexReactClient,
  eventId: Id<"events">,
  fieldIds: Id<"participantFields">[],
  cursor: string | null,
): Effect.Effect<PaginationResult<DoorListRegistration>, DoorListPageRefused> {
  return tryConvexCall(
    () =>
      convex.query(api.registrations.doorListPage, {
        eventId,
        fieldIds,
        paginationOpts: { numItems: DOOR_LIST_PAGE_SIZE, cursor },
      }),
    (cause) =>
      new DoorListPageRefused({
        operation: "loadDoorListPage",
        reason: "ConvexRefused",
        eventId,
        cause,
      }),
  );
}

function doorListPdf(
  convex: ConvexReactClient,
  event: Doc<"events">,
  timeZone: string,
  { includeEmail, fields }: { includeEmail: boolean; fields: DoorListPdfField[] },
): Effect.Effect<Blob, DoorListPageRefused | PdfRendererError> {
  return Effect.gen(function* () {
    const fieldIds = fields.map((field) => field._id);
    const participants: DoorListRegistration[] = [];
    let cursor: string | null = null;
    let isDone = false;

    while (!isDone) {
      const result: PaginationResult<DoorListRegistration> = yield* queryDoorListPage(
        convex,
        event._id,
        fieldIds,
        cursor,
      );

      participants.push(...result.page);
      cursor = result.continueCursor;
      isDone = result.isDone;
    }

    const { generateDoorListPdfBlob } = yield* Effect.promise(
      () => import("@/features/door-list/pdf/generate-door-list-pdf"),
    );

    return yield* generateDoorListPdfBlob({
      eventName: event.name,
      eventDates: formatEventDates(event, timeZone),
      generatedAt: formatDateTimeMinute(Date.now(), timeZone),
      sessions: liveCheckInSessions(event.checkInSessions),
      fields,
      includeEmail,
      participants,
    });
  });
}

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
                DoorListPageRefused: (refused) => getUserErrorMessage(refused.cause, fallback),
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
