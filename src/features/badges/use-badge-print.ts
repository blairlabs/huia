import { withAuditOperation } from "@/lib/audit-operation";
import { useCallback } from "react";
import { useConvex } from "convex/react";
import type { PaginationResult } from "convex/server";
import { ConvexError } from "convex/values";
import { toast, toastError } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useEvent } from "@/lib/use-event";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";
import { useOrg } from "@/lib/use-org";
import {
  resolveParticipant,
  templateToConfig,
  type BadgeRegistration,
} from "@/features/badges/badge-template-config";
import { badgeBrandingFor } from "@/features/badges/badge-branding";
import {
  badgesPdfFilename,
  batchBadgeConfig,
  type BadgePrintOutput,
} from "@/features/badges/badge-print-output";
import { generateBadgePdfBlob } from "@/features/badges/pdf/generate-pdf";
import { printPdfBlob } from "@/features/badges/print-pdf";
import { downloadBlob } from "@/lib/download";
import { chunk, fetchInChunks } from "@/lib/chunk";
import { reprintBadgeConfig } from "@/features/badges/reprint-config";
import { rasterizeLogoSet } from "@/features/badges/use-rasterized-logos";
import type { BadgeConfig } from "@/features/badges/badge-types";

const ALL_REGISTRATIONS_PAGE_SIZE = 500;

export type BadgeBatch =
  | { kind: "selected"; registrationIds: Id<"registrations">[] }
  | { kind: "all" };

type BadgePrintTask =
  | { kind: "printing-one"; registrationId: Id<"registrations"> }
  | { kind: "printing-batch"; output: BadgePrintOutput };

function plural(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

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
    async ({
      loadRegistrations,
      configFor,
    }: {
      loadRegistrations: () => Promise<BadgeRegistration[]>;
      configFor: (template: Parameters<typeof batchBadgeConfig>[0]) => BadgeConfig;
    }) => {
      if (!org) throw new ConvexError("The organisation is still loading");

      const [template, fields, loaded] = await Promise.all([
        convex.query(api.badges.getTemplate, { eventId }),
        convex.query(api.participantFields.listForParticipantTable, { eventId }),
        loadRegistrations(),
      ]);

      if (loaded.length === 0) return null;

      const config = configFor(template);

      const logos = await rasterizeLogoSet(
        org.logoUrl,
        template?.sponsorLogos.map((logo) => logo.url) ?? [],
      );

      const blob = await generateBadgePdfBlob({
        participants: loaded.map((registration) => resolveParticipant(registration, fields)),
        branding: badgeBrandingFor(config, org.accentColor, logos),
        config,
      });

      return { blob, registrationIds: loaded.map(({ _id }) => _id) };
    },
    [convex, eventId, org],
  );

  const printBadge = useCallback(
    (registration: BadgeRegistration) =>
      run({ kind: "printing-one", registrationId: registration._id }, async () => {
        try {
          const rendered = await renderBadges({
            loadRegistrations: () => Promise.resolve([registration]),
            configFor: (template) =>
              reprintBadgeConfig(template ? templateToConfig(template) : undefined),
          });

          if (rendered) {
            await convex.mutation(api.badges.requestReprint, {
              eventId,
              registrationId: registration._id,
            });
            printPdfBlob(rendered.blob);
          }

          toast.success(`Printing badge for ${registration.attendeeName}`);
        } catch (err) {
          toastError(err, "Could not print badge");
        }
      }),
    [convex, eventId, renderBadges, run],
  );

  const printCheckInBadge = useCallback(
    (registrationId: Id<"registrations">, attendeeName: string) =>
      run({ kind: "printing-one", registrationId }, async () => {
        try {
          if (!org) throw new ConvexError("The organisation is still loading");

          const data = await convex.query(api.badges.getBadgeForCheckIn, {
            eventId,
            registrationId,
          });

          const config = reprintBadgeConfig(
            data.template ? templateToConfig(data.template) : undefined,
          );

          const logos = await rasterizeLogoSet(
            org.logoUrl,
            data.template?.sponsorLogos.map((logo) => logo.url) ?? [],
          );

          const blob = await generateBadgePdfBlob({
            participants: [data.participant],
            branding: badgeBrandingFor(config, org.accentColor, logos),
            config,
          });

          await convex.mutation(api.badges.requestReprint, { eventId, registrationId });
          printPdfBlob(blob);
          toast.success(`Printing badge for ${attendeeName}`);
        } catch (err) {
          toastError(err, "Could not print badge");
        }
      }),
    [convex, eventId, org, run],
  );

  const printBadges = useCallback(
    (batch: BadgeBatch, output: BadgePrintOutput) =>
      run({ kind: "printing-batch", output }, async () => {
        try {
          const rendered = await renderBadges({
            loadRegistrations: async () =>
              batch.kind === "all"
                ? await loadAllRegistrations()
                : await fetchInChunks(batch.registrationIds, ALL_REGISTRATIONS_PAGE_SIZE, (ids) =>
                    convex.query(api.registrations.badgesByRegistrationIds, {
                      eventId,
                      registrationIds: ids,
                    }),
                  ),
            configFor: batchBadgeConfig,
          });

          if (!rendered) {
            toast.error("There are no participants to print badges for");

            return;
          }

          const { blob, registrationIds } = rendered;
          const batches = chunk(registrationIds, 100);

          await withAuditOperation(
            convex,
            async (auditBatchId) => {
              for (const ids of batches) {
                await convex.mutation(api.badges.recordBadgeBatch, {
                  eventId,
                  registrationIds: ids,
                  output,
                  auditBatchId,
                });
              }
            },
            batches.length,
          );

          if (output === "download") {
            downloadBlob(blob, badgesPdfFilename(eventName));
          } else {
            printPdfBlob(blob);
            toast.success(`Printing ${plural(registrationIds.length, "badge")}`);
          }
        } catch (err) {
          toastError(
            err,
            output === "download" ? "Could not generate badges" : "Could not print badges",
          );
        }
      }),
    [convex, eventId, eventName, loadAllRegistrations, renderBadges, run],
  );

  return { printBadge, printCheckInBadge, printBadges, printingRegistrationId, batchOutput };
}
