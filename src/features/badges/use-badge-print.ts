import { useCallback } from "react";
import { useConvex } from "convex/react";
import type { PaginationResult } from "convex/server";
import { Match, Result } from "effect";
import { toast, toastError } from "@/lib/toast";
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
import { downloadBlob } from "@/lib/download";
import { fetchInChunks } from "@/lib/chunk";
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

type BadgePrintError = BadgeReprintConfigError | BadgePdfGenerationError;

function plural(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

function showPrintFailure(error: BadgePrintError, fallback: string) {
  const message = Match.value(error).pipe(
    Match.tags({ BadgeReprintConfigError: badgeReprintFailureMessage }),
    Match.orElse(() => fallback),
  );

  toast.error(message);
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

  const loadAllRegistrations = useCallback(async (): Promise<BadgeRegistration[]> => {
    const registrations: BadgeRegistration[] = [];
    let cursor: string | null = null;
    let isDone = false;

    while (!isDone) {
      const result: PaginationResult<BadgeRegistration> = await convex.query(
        api.registrations.badgePage,
        {
          eventId,
          paginationOpts: { numItems: ALL_REGISTRATIONS_PAGE_SIZE, cursor },
        },
      );

      registrations.push(...result.page);
      cursor = result.continueCursor;
      isDone = result.isDone;
    }

    return registrations;
  }, [convex, eventId]);

  const renderBadges = useCallback(
    async (
      orgDocument: OrgDoc,
      {
        loadRegistrations,
        configFor,
      }: {
        loadRegistrations: () => Promise<BadgeRegistration[]>;
        configFor: (
          template: Parameters<typeof batchBadgeConfig>[0],
        ) => Result.Result<BadgeConfig, BadgeReprintConfigError>;
      },
    ): Promise<Result.Result<{ blob: Blob; count: number } | null, BadgePrintError>> => {
      const [template, fields, loaded] = await Promise.all([
        convex.query(api.badges.getTemplate, { eventId }),
        convex.query(api.participantFields.listForParticipantTable, { eventId }),
        loadRegistrations(),
      ]);

      if (loaded.length === 0) return Result.succeed(null);

      const configResult = configFor(template);

      if (Result.isFailure(configResult)) return Result.fail(configResult.failure);

      const config = configResult.success;

      const logos = await rasterizeLogoSet(
        orgDocument.logoUrl,
        template?.sponsorLogos.map((logo) => logo.url) ?? [],
      );

      const blobResult = await generateBadgePdfBlob({
        participants: loaded.map((registration) => resolveParticipant(registration, fields)),
        branding: badgeBrandingFor(config, orgDocument.accentColor, logos),
        config,
      });

      if (Result.isFailure(blobResult)) return Result.fail(blobResult.failure);

      return Result.succeed({ blob: blobResult.success, count: loaded.length });
    },
    [convex, eventId],
  );

  const printBadge = useCallback(
    (registration: BadgeRegistration) =>
      run({ kind: "printing-one", registrationId: registration._id }, async () => {
        if (!org) return toast.error("The organisation is still loading. Try again in a moment.");

        try {
          const rendered = await renderBadges(org, {
            loadRegistrations: () => Promise.resolve([registration]),
            configFor: (template) =>
              reprintBadgeConfig(template ? templateToConfig(template) : undefined),
          });

          if (Result.isFailure(rendered))
            return showPrintFailure(rendered.failure, "Could not print badge. Try again.");

          if (rendered.success) printPdfBlob(rendered.success.blob);
          toast.success(`Printing badge for ${registration.attendeeName}`);
        } catch (cause) {
          toastError(cause, "Could not print badge. Try again.");
        }
      }),
    [org, renderBadges, run],
  );

  const printCheckInBadge = useCallback(
    (registrationId: Id<"registrations">, attendeeName: string) =>
      run({ kind: "printing-one", registrationId }, async () => {
        if (!org) return toast.error("The organisation is still loading. Try again in a moment.");

        try {
          const data = await convex.query(api.badges.getBadgeForCheckIn, {
            eventId,
            registrationId,
          });

          const configResult = reprintBadgeConfig(
            data.template ? templateToConfig(data.template) : undefined,
          );

          if (Result.isFailure(configResult))
            return toast.error(badgeReprintFailureMessage(configResult.failure));

          const config = configResult.success;

          const logos = await rasterizeLogoSet(
            org.logoUrl,
            data.template?.sponsorLogos.map((logo) => logo.url) ?? [],
          );

          const blobResult = await generateBadgePdfBlob({
            participants: [data.participant],
            branding: badgeBrandingFor(config, org.accentColor, logos),
            config,
          });

          if (Result.isFailure(blobResult))
            return showPrintFailure(blobResult.failure, "Could not print badge. Try again.");

          printPdfBlob(blobResult.success);
          toast.success(`Printing badge for ${attendeeName}`);
        } catch (cause) {
          toastError(cause, "Could not print badge. Try again.");
        }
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

        try {
          const rendered = await renderBadges(org, {
            loadRegistrations: async () =>
              batch.kind === "all"
                ? await loadAllRegistrations()
                : await fetchInChunks(batch.registrationIds, ALL_REGISTRATIONS_PAGE_SIZE, (ids) =>
                    convex.query(api.registrations.badgesByRegistrationIds, {
                      eventId,
                      registrationIds: ids,
                    }),
                  ),
            configFor: (template) => Result.succeed(batchBadgeConfig(template)),
          });

          if (Result.isFailure(rendered)) return showPrintFailure(rendered.failure, fallback);

          if (!rendered.success)
            return toast.error(
              "There are no participants to print badges for. Check the participant list and try again.",
            );

          const { blob, count } = rendered.success;

          if (output === "download") {
            downloadBlob(blob, badgesPdfFilename(eventName));
          } else {
            printPdfBlob(blob);
            toast.success(`Printing ${plural(count, "badge")}`);
          }

          outcome = { ok: true };
        } catch (cause) {
          toastError(cause, fallback);
        }
      });

      return outcome;
    },
    [convex, eventId, eventName, loadAllRegistrations, org, renderBadges, run],
  );

  return { printBadge, printCheckInBadge, printBadges, printingRegistrationId, batchOutput };
}
