import { useCallback, useReducer, useRef } from "react";
import { useConvex } from "convex/react";
import type { PaginationResult } from "convex/server";
import { ConvexError } from "convex/values";
import { toast, toastError } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";
import {
  resolveParticipant,
  templateToConfig,
  type BadgeRegistration,
} from "@/features/printables/badge-template-config";
import { badgeBrandingFor } from "@/features/printables/badge-branding";
import {
  badgesPdfFilename,
  batchBadgeConfig,
  type BadgePrintOutput,
} from "@/features/printables/badge-print-output";
import { generateBadgePdfBlob } from "@/features/printables/pdf/generate-pdf";
import { downloadPdfBlob, printPdfBlob } from "@/features/printables/print-pdf";
import { reprintBadgeConfig } from "@/features/printables/reprint-config";
import { rasterizeLogoSet } from "@/features/printables/use-rasterized-logos";
import type { BadgeConfig } from "@/features/printables/printable-types";

const ALL_REGISTRATIONS_PAGE_SIZE = 500;

export type BadgeBatch =
  | { kind: "registrations"; registrations: BadgeRegistration[] }
  | { kind: "all" };

export type BadgePrintState =
  | { kind: "idle" }
  | { kind: "printing-one"; registrationId: Id<"registrations"> }
  | { kind: "printing-batch"; output: BadgePrintOutput };

export type BadgePrintEvent =
  | { type: "print-started"; registrationId: Id<"registrations"> }
  | { type: "batch-started"; output: BadgePrintOutput }
  | { type: "print-settled" };

export function initialBadgePrintState(): BadgePrintState {
  return { kind: "idle" };
}

export function badgePrintReducer(state: BadgePrintState, event: BadgePrintEvent): BadgePrintState {
  switch (event.type) {
    case "print-started":
      return state.kind === "idle"
        ? { kind: "printing-one", registrationId: event.registrationId }
        : state;

    case "batch-started":
      return state.kind === "idle" ? { kind: "printing-batch", output: event.output } : state;

    case "print-settled":
      return { kind: "idle" };
  }
}

function plural(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

export function useBadgePrint(eventId: Id<"events">) {
  const convex = useConvex();
  const { org } = useOrg();
  const { event } = useEvent();
  const eventName = event?.name ?? "";

  const [state, dispatch] = useReducer(badgePrintReducer, initialBadgePrintState());
  const running = useRef(false);

  const printingRegistrationId = state.kind === "printing-one" ? state.registrationId : null;
  const batchOutput = state.kind === "printing-batch" ? state.output : null;

  const loadAllRegistrations = useCallback(async (): Promise<BadgeRegistration[]> => {
    const registrations: BadgeRegistration[] = [];
    let cursor: string | null = null;
    let isDone = false;

    while (!isDone) {
      const result: PaginationResult<BadgeRegistration> = await convex.query(
        api.registrations.exportPage,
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
      registrations,
      configFor,
    }: {
      registrations: BadgeRegistration[] | null;
      configFor: (template: Parameters<typeof batchBadgeConfig>[0]) => BadgeConfig;
    }) => {
      if (!org) throw new ConvexError("The Organisation is still loading");

      const [template, fields, loaded] = await Promise.all([
        convex.query(api.printables.getTemplate, { eventId }),
        convex.query(api.participantFields.listForParticipantTable, { eventId }),
        registrations ?? loadAllRegistrations(),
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

      return { blob, count: loaded.length };
    },
    [convex, eventId, loadAllRegistrations, org],
  );

  const exclusive = useCallback(async (start: BadgePrintEvent, work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    dispatch(start);

    try {
      await work();
    } finally {
      running.current = false;
      dispatch({ type: "print-settled" });
    }
  }, []);

  const printBadge = useCallback(
    (registration: BadgeRegistration) =>
      exclusive({ type: "print-started", registrationId: registration._id }, async () => {
        try {
          const rendered = await renderBadges({
            registrations: [registration],
            configFor: (template) =>
              reprintBadgeConfig(template ? templateToConfig(template) : undefined),
          });

          if (rendered) printPdfBlob(rendered.blob);
          toast.success(`Printing badge for ${registration.attendeeName}`);
        } catch (err) {
          toastError(err, "Could not print badge");
        }
      }),
    [exclusive, renderBadges],
  );

  const printBadges = useCallback(
    (batch: BadgeBatch, output: BadgePrintOutput) =>
      exclusive({ type: "batch-started", output }, async () => {
        try {
          const rendered = await renderBadges({
            registrations: batch.kind === "all" ? null : batch.registrations,
            configFor: batchBadgeConfig,
          });

          if (!rendered) {
            toast.error("There are no Participants to print badges for");

            return;
          }

          const { blob, count } = rendered;

          if (output === "download") {
            downloadPdfBlob(blob, badgesPdfFilename(eventName));
          } else {
            printPdfBlob(blob);
            toast.success(`Printing ${plural(count, "badge")}`);
          }
        } catch (err) {
          toastError(
            err,
            output === "download" ? "Could not generate badges" : "Could not print badges",
          );
        }
      }),
    [eventName, exclusive, renderBadges],
  );

  return { printBadge, printBadges, printingRegistrationId, batchOutput };
}
