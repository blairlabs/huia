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
  | { status: "idle" }
  | { status: "printing-one"; registrationId: Id<"registrations"> }
  | { status: "done" }
  | { status: "error" };

export type BadgePrintEvent =
  | { type: "print-started"; registrationId: Id<"registrations"> }
  | { type: "print-finished" }
  | { type: "print-failed" };

export function idleBadgePrintState(): BadgePrintState {
  return { status: "idle" };
}

export function badgePrintReducer(state: BadgePrintState, event: BadgePrintEvent): BadgePrintState {
  switch (event.type) {
    case "print-started":
      return state.status === "printing-one"
        ? state
        : { status: "printing-one", registrationId: event.registrationId };

    case "print-finished":
      return state.status === "printing-one" ? { status: "done" } : state;

    case "print-failed":
      return state.status === "printing-one" ? { status: "error" } : state;
  }
}

export function useBadgePrint(eventId: Id<"events">) {
  const convex = useConvex();
  const { org } = useOrg();

  const [state, dispatch] = useReducer(badgePrintReducer, idleBadgePrintState());

  const printingRegistrationId = state.status === "printing-one" ? state.registrationId : null;

  const printBadge = useCallback(
    async (registration: BadgeRegistration) => {
      if (!org) {
        toast.error("The Organisation is still loading");

        return;
      }

      if (state.status === "printing-one") return;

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
        dispatch({ type: "print-finished" });
      } catch (err) {
        toastError(err, "Could not print badge");
        dispatch({ type: "print-failed" });
      }
    },
    [convex, eventId, org, state.status],
  );

  return { printBadge, printingRegistrationId };
}
