import { useCallback, useReducer } from "react";
import { useConvex } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrg } from "@/lib/use-org";
import {
  resolveParticipant,
  templateToConfig,
  type BadgeRegistration,
} from "@/features/printables/badge-template-config";
import { badgeBrandingFor } from "@/features/printables/badge-branding";
import { generateBadgePdfBlob } from "@/features/printables/pdf/generate-pdf";
import { printPdfBlob } from "@/features/printables/print-pdf";
import { reprintBadgeConfig } from "@/features/printables/reprint-config";
import { rasterizeLogoSet } from "@/features/printables/use-rasterized-logos";

export type BadgePrintState =
  | { kind: "idle" }
  | { kind: "printing-one"; registrationId: Id<"registrations"> };

export type BadgePrintEvent =
  | { type: "print-started"; registrationId: Id<"registrations"> }
  | { type: "print-settled" };

export function initialBadgePrintState(): BadgePrintState {
  return { kind: "idle" };
}

export function badgePrintReducer(state: BadgePrintState, event: BadgePrintEvent): BadgePrintState {
  switch (event.type) {
    case "print-started":
      return state.kind === "printing-one"
        ? state
        : { kind: "printing-one", registrationId: event.registrationId };

    case "print-settled":
      return { kind: "idle" };
  }
}

export function useBadgePrint(eventId: Id<"events">) {
  const convex = useConvex();
  const { org } = useOrg();

  const [state, dispatch] = useReducer(badgePrintReducer, initialBadgePrintState());

  const printingRegistrationId = state.kind === "printing-one" ? state.registrationId : null;

  const printBadge = useCallback(
    async (registration: BadgeRegistration) => {
      if (!org) {
        toast.error("The Organisation is still loading");

        return;
      }

      if (state.kind === "printing-one") return;

      dispatch({ type: "print-started", registrationId: registration._id });

      try {
        const [template, fields] = await Promise.all([
          convex.query(api.printables.getTemplate, { eventId }),
          convex.query(api.participantFields.listForParticipantTable, { eventId }),
        ]);

        const config = reprintBadgeConfig(template ? templateToConfig(template) : undefined);

        const logos = await rasterizeLogoSet(
          org.logoUrl,
          template?.sponsorLogos.map((logo) => logo.url) ?? [],
        );

        const participant = resolveParticipant(registration, fields);

        const blob = await generateBadgePdfBlob({
          participants: [participant],
          branding: badgeBrandingFor(config, org.accentColor, logos),
          config,
        });

        printPdfBlob(blob);
        toast.success(`Printing badge for ${registration.attendeeName}`);
      } catch (err) {
        toastError(err, "Could not print badge");
      } finally {
        dispatch({ type: "print-settled" });
      }
    },
    [convex, eventId, org, state.kind],
  );

  return { printBadge, printingRegistrationId };
}
