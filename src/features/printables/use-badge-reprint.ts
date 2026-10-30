import { useCallback, useState } from "react";
import { useConvex } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrg } from "@/lib/use-org";
import { toastError } from "@/lib/toast";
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

export function useBadgeReprint(eventId: Id<"events">) {
  const convex = useConvex();
  const { org } = useOrg();

  const [printingRegistrationId, setPrintingRegistrationId] = useState<Id<"registrations"> | null>(
    null,
  );

  const printBadge = useCallback(
    async (registration: BadgeRegistration) => {
      if (!org) {
        toast.error("The Organisation is still loading");

        return;
      }

      if (printingRegistrationId) return;
      setPrintingRegistrationId(registration._id);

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

        await convex.mutation(api.printables.recordBadgeReprint, {
          eventId,
          registrationId: registration._id,
        });
        printPdfBlob(blob);
        toast.success(`Printing badge for ${registration.attendeeName}`);
      } catch (err) {
        toastError(err, "Could not print badge");
      } finally {
        setPrintingRegistrationId(null);
      }
    },
    [convex, eventId, org, printingRegistrationId],
  );

  return { printBadge, printingRegistrationId };
}
