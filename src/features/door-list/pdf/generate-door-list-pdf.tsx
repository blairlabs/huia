import { Result } from "effect";
import { sortDoorListParticipants } from "@/shared/door-list";
import type { DoorListPdfDocumentProps } from "@/features/door-list/pdf/door-list-document";
import { allResultsFailFast } from "@/lib/all-results-fail-fast";
import { runPdf, type PdfRendererError } from "@/lib/pdf-renderer";

/**
 * Generate a door-list PDF Blob, sorting Participants for the paper list.
 *
 * @returns The generated PDF Blob, or fails with `PdfRendererError`.
 */
export async function generateDoorListPdfBlob(
  props: DoorListPdfDocumentProps,
): Promise<Result.Result<Blob, PdfRendererError>> {
  const loaded = await allResultsFailFast([
    runPdf("loadRenderer", "RendererUnavailable", () => import("@react-pdf/renderer")),
    runPdf(
      "loadDoorListDoc",
      "DocumentUnavailable",
      () => import("@/features/door-list/pdf/door-list-document"),
    ),
  ]);

  if (Result.isFailure(loaded)) return Result.fail(loaded.failure);
  const [renderer, documentModule] = loaded.success;
  const { DoorListPdfDocument } = documentModule;

  const document = (
    <DoorListPdfDocument {...props} participants={sortDoorListParticipants(props.participants)} />
  );

  return await runPdf("renderPdf", "RenderFailed", () => renderer.pdf(document).toBlob());
}
