import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/components/dashboard/printables/types";

// Generate the print-ready badge sheet as a PDF blob. `@react-pdf/renderer` and
// the embedded fonts are heavy, so they're dynamically imported here — keeping
// them out of the Printables route's initial bundle until the first export.
export async function generateBadgePdfBlob(props: {
  participants: BadgeParticipant[];
  branding: BadgeBranding;
  config: BadgeConfig;
}): Promise<Blob> {
  const [{ pdf }, { default: BadgeSheetDocument }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/components/dashboard/printables/badge-document"),
  ]);
  return pdf(<BadgeSheetDocument {...props} />).toBlob();
}
