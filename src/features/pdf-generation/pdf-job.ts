import { Effect } from "effect";
import { generateBadgePdfBlob } from "@/features/badges/pdf/generate-pdf";
import type { BadgePdfGenerationError } from "@/features/badges/pdf/generate-pdf";
import type { BadgeFontError } from "@/features/badges/badge-text-metrics";
import type { DoorListPdfDocumentProps } from "@/features/door-list/pdf/door-list-document";
import type { DoorListPdfGenerationError } from "@/features/door-list/pdf/generate-door-list-pdf";
import { runPdf } from "@/lib/pdf-renderer";
import type { PdfRendererError } from "@/lib/pdf-renderer";
import { describeWorkerError } from "@/lib/worker-error";
import type { WorkerErrorDetails } from "@/lib/worker-error";
import { casesHandled } from "@/shared/defects";

/** One PDF to make, with everything its generator needs. It is plain data, so it can be posted to a worker. */
export type PdfJob =
  | { kind: "badges"; props: Parameters<typeof generateBadgePdfBlob>[0] }
  | { kind: "door-list"; props: DoorListPdfDocumentProps };

/** Expected failures when making the PDF of a `PdfJob`. */
export type PdfJobError = BadgePdfGenerationError | DoorListPdfGenerationError;

/** Message posted back by the PDF worker for one job. */
export type PdfWorkerResponse =
  | { kind: "ok"; blob: Blob }
  | {
      kind: "font-error";
      operation: BadgeFontError["operation"];
      reason: BadgeFontError["reason"];
      src: string;
      cause?: WorkerErrorDetails;
    }
  | {
      kind: "renderer-error";
      operation: PdfRendererError["operation"];
      reason: PdfRendererError["reason"];
      cause: WorkerErrorDetails;
    }
  | { kind: "defect"; error: WorkerErrorDetails; stack?: string };

/**
 * Makes a job's PDF on the thread that calls it, which stays busy until the PDF is ready.
 *
 * @returns The generated PDF Blob, or fails with `PdfJobError` (`BadgeFontError | PdfRendererError`).
 */
export const renderPdfJob = Effect.fnUntraced(function* (
  job: PdfJob,
): Effect.fn.Return<Blob, PdfJobError> {
  switch (job.kind) {
    case "badges":
      return yield* generateBadgePdfBlob(job.props);
    case "door-list": {
      const { generateDoorListPdfBlob } = yield* runPdf(
        "loadDoorListDoc",
        "DocumentUnavailable",
        () => import("@/features/door-list/pdf/generate-door-list-pdf"),
      );

      return yield* generateDoorListPdfBlob(job.props);
    }

    default:
      return casesHandled(job);
  }
});

/**
 * Runs a PDF job inside the worker and encodes every outcome into a structured-cloneable `PdfWorkerResponse`.
 *
 * @returns Always succeeds with the `PdfWorkerResponse` to post back to the page; expected `PdfJobError` failures and defects are encoded as response variants.
 */
export function answerPdfJob(
  job: PdfJob,
  render: typeof renderPdfJob = renderPdfJob,
): Effect.Effect<PdfWorkerResponse> {
  return Effect.suspend(() => render(job)).pipe(
    Effect.map((blob): PdfWorkerResponse => ({ kind: "ok", blob })),
    Effect.catchTags({
      BadgeFontError: ({ operation, reason, src, cause }) =>
        Effect.succeed<PdfWorkerResponse>({
          kind: "font-error",
          operation,
          reason,
          src,
          ...(cause === undefined ? null : { cause: describeWorkerError(cause) }),
        }),
      PdfRendererError: ({ operation, reason, cause }) =>
        Effect.succeed<PdfWorkerResponse>({
          kind: "renderer-error",
          operation,
          reason,
          cause: describeWorkerError(cause),
        }),
    }),
    Effect.catchDefect((defect) =>
      Effect.succeed<PdfWorkerResponse>({
        kind: "defect",
        error: describeWorkerError(defect),
        stack: defect instanceof Error ? defect.stack : undefined,
      }),
    ),
  );
}
