import type { BadgeBranding, BadgeConfig, BadgeParticipant } from "@/features/badges/badge-types";
import { badgeTextRequests } from "@/features/badges/badge-layout";
import { loadBadgeTextMeasurer } from "@/features/badges/badge-text-metrics";
import type { BadgeFontError } from "@/features/badges/badge-text-metrics";
import { allResultsFailFast } from "@/lib/all-results-fail-fast";
import { runPdf } from "@/lib/pdf-renderer";
import type { PdfRendererError } from "@/lib/pdf-renderer";
import { Result } from "effect";

/** Expected failures when generating a badge PDF. */
export type BadgePdfGenerationError = BadgeFontError | PdfRendererError;

/**
 * Renders the supplied participants onto badge sheets using the given branding and config.
 *
 * @returns The generated PDF Blob, or fails with `BadgeFontError | PdfRendererError`.
 */
export async function generateBadgePdfBlob(props: {
  participants: (BadgeParticipant | undefined)[];
  branding: BadgeBranding;
  config: BadgeConfig;
}): Promise<Result.Result<Blob, BadgePdfGenerationError>> {
  const loaded = await allResultsFailFast([
    runPdf("loadRenderer", "RendererUnavailable", () => import("@react-pdf/renderer")),
    runPdf(
      "loadBadgeDoc",
      "DocumentUnavailable",
      () => import("@/features/badges/pdf/badge-document"),
    ),
    loadBadgeTextMeasurer(badgeTextRequests(props.config, props.participants)),
  ]);

  if (Result.isFailure(loaded)) return Result.fail(loaded.failure);
  const [renderer, documentModule, measure] = loaded.success;
  const document = documentModule.BadgeSheetDocument({ ...props, measure });

  return await runPdf("renderPdf", "RenderFailed", () => renderer.pdf(document).toBlob());
}
