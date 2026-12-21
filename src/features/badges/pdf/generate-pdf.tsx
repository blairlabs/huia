import type { BadgeBranding, BadgeConfig, BadgeParticipant } from "@/features/badges/badge-types";
import { badgeTextRequests } from "@/features/badges/badge-layout";
import { loadBadgeTextMeasurer } from "@/features/badges/badge-text-metrics";
import type { BadgeFontError } from "@/features/badges/badge-text-metrics";
import { runPdf } from "@/lib/pdf-renderer";
import type { PdfRendererError } from "@/lib/pdf-renderer";
import { Effect } from "effect";

/** Expected failures when generating a badge PDF. */
export type BadgePdfGenerationError = BadgeFontError | PdfRendererError;

/**
 * Renders the supplied participants onto badge sheets using the given branding and config.
 *
 * @returns The generated PDF Blob, or fails with `BadgeFontError | PdfRendererError`. A badge that does not fit the sheet is a defect.
 */
export function generateBadgePdfBlob(props: {
  participants: (BadgeParticipant | undefined)[];
  branding: BadgeBranding;
  config: BadgeConfig;
}): Effect.Effect<Blob, BadgePdfGenerationError> {
  return Effect.gen(function* () {
    const [renderer, documentModule, measure] = yield* Effect.all(
      [
        runPdf("loadRenderer", "RendererUnavailable", () => import("@react-pdf/renderer")),
        runPdf(
          "loadBadgeDoc",
          "DocumentUnavailable",
          () => import("@/features/badges/pdf/badge-document"),
        ),
        loadBadgeTextMeasurer(badgeTextRequests(props.config, props.participants)),
      ],
      { concurrency: "unbounded" },
    );

    const document = documentModule.BadgeSheetDocument({ ...props, measure });

    return yield* runPdf("renderPdf", "RenderFailed", () => renderer.pdf(document).toBlob());
  });
}
