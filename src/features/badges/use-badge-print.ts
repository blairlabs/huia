import { useCallback } from "react";
import { useConvex } from "convex/react";
import type { ConvexReactClient } from "convex/react";
import type { PaginationResult } from "convex/server";
import { Data, Effect, Match, Result } from "effect";
import { toast } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useEvent } from "@/lib/use-event";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";
import { useOrg } from "@/lib/use-org";
import type { OrgDoc } from "@/lib/convex-queries";
import { resolveParticipant, templateToConfig } from "@/features/badges/badge-template-config";
import type { BadgeRegistration } from "@/features/badges/badge-template-config";
import { badgeBrandingFor } from "@/features/badges/badge-branding";
import { badgesPdfFilename, batchBadgeConfig } from "@/features/badges/badge-print-output";
import type { BadgePrintOutput } from "@/features/badges/badge-print-output";
import { generateBadgePdfBlob } from "@/features/badges/pdf/generate-pdf";
import type { BadgePdfGenerationError } from "@/features/badges/pdf/generate-pdf";
import { printPdfBlob } from "@/lib/print-pdf";
import type { PdfPrintError } from "@/lib/print-pdf";
import { downloadBlob } from "@/lib/download";
import { fetchInChunks } from "@/lib/chunk";
import { tryConvexCall } from "@/lib/convex-refusal";
import { getUserErrorMessage } from "@/lib/errors";
import { runClientEffect } from "@/lib/run-client-effect";
import { badgeReprintFailureMessage, reprintBadgeConfig } from "@/features/badges/reprint-config";
import type { BadgeReprintConfigError } from "@/features/badges/reprint-config";
import { rasterizeLogoSet } from "@/features/badges/use-rasterized-logos";
import type { BadgeConfig } from "@/features/badges/badge-types";

const ALL_REGISTRATIONS_PAGE_SIZE = 500;

/**
 * Which registrations to print badges for: explicit registration IDs or every registration of the Event.
 */
export type BadgeBatch =
  | { kind: "selected"; registrationIds: Id<"registrations">[] }
  | { kind: "all" };

/** A badge batch succeeds only after its print or download has been handed off to the browser. */
export type BadgePrintOutcome = { ok: true } | { ok: false };

type BadgePrintTask =
  | { kind: "printing-one"; registrationId: Id<"registrations"> }
  | { kind: "printing-batch"; output: BadgePrintOutput };

/** Convex refused a badge query with a user-facing error. */
class BadgeQueryRefused extends Data.TaggedError("BadgeQueryRefused")<{
  readonly operation: "loadBadgeData";
  readonly reason: "ConvexRefused";
  readonly eventId: Id<"events">;
  readonly cause: unknown;
}> {}

/** A badge batch matched no registrations. */
class NoBadgeParticipants extends Data.TaggedError("NoBadgeParticipants")<{
  readonly operation: "renderBadges";
  readonly reason: "NoRegistrations";
  readonly eventId: Id<"events">;
}> {}

type BadgePrintError =
  | BadgeReprintConfigError
  | BadgePdfGenerationError
  | PdfPrintError
  | BadgeQueryRefused
  | NoBadgeParticipants;

function queryBadgeData<A>(
  eventId: Id<"events">,
  call: () => Promise<A>,
): Effect.Effect<A, BadgeQueryRefused> {
  return tryConvexCall(
    call,
    (cause) =>
      new BadgeQueryRefused({
        operation: "loadBadgeData",
        reason: "ConvexRefused",
        eventId,
        cause,
      }),
  );
}

function plural(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

function printFailureMessage(error: BadgePrintError, fallback: string): string {
  return Match.valueTags(error, {
    BadgeReprintConfigError: badgeReprintFailureMessage,
    BadgeQueryRefused: (refused) => getUserErrorMessage(refused.cause, fallback),
    NoBadgeParticipants: () =>
      "There are no participants to print badges for. Check the participant list and try again.",
    BadgeFontError: () => fallback,
    PdfRendererError: () => fallback,
    PdfPrintError: () => fallback,
  });
}

/**
 * Runs a badge print program that ends by handing its PDF to the browser, showing `fallback` or a
 * more specific message when it fails. A defect rejected by `runClientEffect` is already reported,
 * so it only shows `fallback`.
 *
 * @returns `{ ok: true }` only after the program handed off its PDF and `onHandedOff` ran.
 */
async function runBadgePrint<A>(
  program: Effect.Effect<A, BadgePrintError>,
  fallback: string,
  onHandedOff: (value: A) => void,
): Promise<BadgePrintOutcome> {
  try {
    const result = await runClientEffect(program);

    if (Result.isFailure(result)) {
      toast.error(printFailureMessage(result.failure, fallback));

      return { ok: false };
    }

    onHandedOff(result.success);

    return { ok: true };
  } catch {
    toast.error(fallback);

    return { ok: false };
  }
}

function queryBadgePage(
  convex: ConvexReactClient,
  eventId: Id<"events">,
  cursor: string | null,
): Effect.Effect<PaginationResult<BadgeRegistration>, BadgeQueryRefused> {
  return queryBadgeData(eventId, () =>
    convex.query(api.registrations.badgePage, {
      eventId,
      paginationOpts: { numItems: ALL_REGISTRATIONS_PAGE_SIZE, cursor },
    }),
  );
}

function loadAllRegistrations(
  convex: ConvexReactClient,
  eventId: Id<"events">,
): Effect.Effect<BadgeRegistration[], BadgeQueryRefused> {
  return Effect.gen(function* () {
    const registrations: BadgeRegistration[] = [];
    let cursor: string | null = null;
    let isDone = false;

    while (!isDone) {
      const result: PaginationResult<BadgeRegistration> = yield* queryBadgePage(
        convex,
        eventId,
        cursor,
      );

      registrations.push(...result.page);
      cursor = result.continueCursor;
      isDone = result.isDone;
    }

    return registrations;
  });
}

function renderBadges(
  convex: ConvexReactClient,
  eventId: Id<"events">,
  orgDocument: OrgDoc,
  {
    loadRegistrations,
    configFor,
  }: {
    loadRegistrations: Effect.Effect<BadgeRegistration[], BadgeQueryRefused>;
    configFor: (
      template: Parameters<typeof batchBadgeConfig>[0],
    ) => Result.Result<BadgeConfig, BadgeReprintConfigError>;
  },
): Effect.Effect<{ blob: Blob; count: number }, BadgePrintError> {
  return Effect.gen(function* () {
    const [template, fields, loaded] = yield* Effect.all(
      [
        queryBadgeData(eventId, () => convex.query(api.badges.getTemplate, { eventId })),
        queryBadgeData(eventId, () =>
          convex.query(api.participantFields.listForParticipantTable, { eventId }),
        ),
        loadRegistrations,
      ],
      { concurrency: "unbounded" },
    );

    if (loaded.length === 0)
      return yield* new NoBadgeParticipants({
        operation: "renderBadges",
        reason: "NoRegistrations",
        eventId,
      });

    const config = yield* Effect.fromResult(configFor(template));

    const logos = yield* rasterizeLogoSet(
      orgDocument.logoUrl,
      template?.sponsorLogos.map((logo) => logo.url) ?? [],
    );

    const blob = yield* generateBadgePdfBlob({
      participants: loaded.map((registration) => resolveParticipant(registration, fields)),
      branding: badgeBrandingFor(config, orgDocument.accentColor, logos),
      config,
    });

    return { blob, count: loaded.length };
  });
}

function renderCheckInBadge(
  convex: ConvexReactClient,
  eventId: Id<"events">,
  orgDocument: OrgDoc,
  registrationId: Id<"registrations">,
): Effect.Effect<Blob, BadgePrintError> {
  return Effect.gen(function* () {
    const data = yield* queryBadgeData(eventId, () =>
      convex.query(api.badges.getBadgeForCheckIn, { eventId, registrationId }),
    );

    const config = yield* Effect.fromResult(
      reprintBadgeConfig(data.template ? templateToConfig(data.template) : undefined),
    );

    const logos = yield* rasterizeLogoSet(
      orgDocument.logoUrl,
      data.template?.sponsorLogos.map((logo) => logo.url) ?? [],
    );

    return yield* generateBadgePdfBlob({
      participants: [data.participant],
      branding: badgeBrandingFor(config, orgDocument.accentColor, logos),
      config,
    });
  });
}

/**
 * Provides single, check-in, and batch badge printing actions for the current Event, plus the in-progress registration or batch output.
 */
export function useBadgePrint() {
  const convex = useConvex();
  const { org } = useOrg();
  const { eventId, event } = useEvent();
  const eventName = event?.name ?? "";

  const { state, run } = useExclusiveTask<BadgePrintTask>();

  const printingRegistrationId = state.kind === "printing-one" ? state.registrationId : null;
  const batchOutput = state.kind === "printing-batch" ? state.output : null;

  const printBadge = useCallback(
    (registration: BadgeRegistration) =>
      run({ kind: "printing-one", registrationId: registration._id }, async () => {
        if (!org) return toast.error("The organisation is still loading. Try again in a moment.");

        await runBadgePrint(
          renderBadges(convex, eventId, org, {
            loadRegistrations: Effect.succeed([registration]),
            configFor: (template) =>
              reprintBadgeConfig(template ? templateToConfig(template) : undefined),
          }).pipe(Effect.flatMap(({ blob }) => printPdfBlob(blob))),
          "Could not print badge. Try again.",
          () => toast.success(`Printing badge for ${registration.attendeeName}`),
        );
      }),
    [convex, eventId, org, run],
  );

  const printCheckInBadge = useCallback(
    (registrationId: Id<"registrations">, attendeeName: string) =>
      run({ kind: "printing-one", registrationId }, async () => {
        if (!org) return toast.error("The organisation is still loading. Try again in a moment.");

        await runBadgePrint(
          renderCheckInBadge(convex, eventId, org, registrationId).pipe(
            Effect.flatMap(printPdfBlob),
          ),
          "Could not print badge. Try again.",
          () => toast.success(`Printing badge for ${attendeeName}`),
        );
      }),
    [convex, eventId, org, run],
  );

  const printBadges = useCallback(
    async (batch: BadgeBatch, output: BadgePrintOutput): Promise<BadgePrintOutcome> => {
      let outcome: BadgePrintOutcome = { ok: false };

      await run({ kind: "printing-batch", output }, async () => {
        const fallback =
          output === "download"
            ? "Could not generate badges. Try again."
            : "Could not print badges. Try again.";

        if (!org) return toast.error("The organisation is still loading. Try again in a moment.");

        outcome = await runBadgePrint(
          renderBadges(convex, eventId, org, {
            loadRegistrations:
              batch.kind === "all"
                ? loadAllRegistrations(convex, eventId)
                : queryBadgeData(eventId, () =>
                    fetchInChunks(batch.registrationIds, ALL_REGISTRATIONS_PAGE_SIZE, (ids) =>
                      convex.query(api.registrations.badgesByRegistrationIds, {
                        eventId,
                        registrationIds: ids,
                      }),
                    ),
                  ),
            configFor: (template) => Result.succeed(batchBadgeConfig(template)),
          }).pipe(
            Effect.tap(({ blob }) =>
              output === "download"
                ? Effect.sync(() => downloadBlob(blob, badgesPdfFilename(eventName)))
                : printPdfBlob(blob),
            ),
          ),
          fallback,
          ({ count }) => {
            if (output === "print") toast.success(`Printing ${plural(count, "badge")}`);
          },
        );
      });

      return outcome;
    },
    [convex, eventId, eventName, org, run],
  );

  return { printBadge, printCheckInBadge, printBadges, printingRegistrationId, batchOutput };
}
