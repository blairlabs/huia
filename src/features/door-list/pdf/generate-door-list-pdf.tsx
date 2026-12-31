import { Effect } from "effect";
import { sortDoorListParticipants } from "@/shared/door-list";
import type { DoorListPdfDocumentProps } from "@/features/door-list/pdf/door-list-document";
import { loadDoorListFonts } from "@/features/door-list/pdf/door-list-fonts";
import type { BadgeFontError } from "@/features/badges/badge-text-metrics";
import { runPdf } from "@/lib/pdf-renderer";
import type { PdfRendererError } from "@/lib/pdf-renderer";

/** Expected failures when generating a door-list PDF. */
export type DoorListPdfGenerationError = BadgeFontError | PdfRendererError;

/**
 * Generate a door-list PDF Blob, sorting Participants for the paper list and registering badge fonts after the renderer loads.
 *
 * @returns The generated PDF Blob, or fails with `BadgeFontError | PdfRendererError`. A badge fonts module that cannot be loaded or registered is a defect.
 */
export const generateDoorListPdfBlob = Effect.fnUntraced(function* (
  props: DoorListPdfDocumentProps,
): Effect.fn.Return<Blob, DoorListPdfGenerationError> {
  const renderer = yield* runPdf(
    "loadRenderer",
    "RendererUnavailable",
    () => import("@react-pdf/renderer"),
  );

  const { DoorListPdfDocument } = yield* runPdf(
    "loadDoorListDoc",
    "DocumentUnavailable",
    () => import("@/features/door-list/pdf/door-list-document"),
  );

  const { registerBadgeFonts } = yield* Effect.promise(
    () => import("@/features/badges/pdf/badge-fonts"),
  );

  registerBadgeFonts();

  const fonts = yield* loadDoorListFonts(props);

  const document = (
    <DoorListPdfDocument
      {...props}
      fonts={fonts}
      participants={sortDoorListParticipants(props.participants)}
    />
  );

  return yield* runPdf("renderPdf", "RenderFailed", () => renderer.pdf(document).toBlob());
});
