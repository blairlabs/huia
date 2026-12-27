import { Data, Effect } from "effect";
import type { Scope } from "effect";
import { BadgeFontError } from "@/features/badges/badge-text-metrics";
import { renderPdfJob } from "@/features/pdf-generation/pdf-job";
import type { PdfJob, PdfJobError, PdfWorkerResponse } from "@/features/pdf-generation/pdf-job";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { PdfRendererError } from "@/lib/pdf-renderer";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";

/** Minimum participant count before a PDF job runs in a web worker; smaller jobs stay on the page because starting a worker and loading the renderer takes longer than rendering them. */
export const WORKER_MIN_PARTICIPANTS = 20;

/** Expected failure of the PDF worker itself, not of the PDF; the page makes the PDF instead. */
export class PdfWorkerUnavailable extends Data.TaggedError("PdfWorkerUnavailable")<{
  readonly operation: "startWorker" | "postJob" | "renderPdf";
  readonly reason: "WorkerStartFailed" | "JobRejected" | "WorkerCrashed" | "ModulesUnavailable";
  readonly message: string;
  readonly cause?: unknown;
}> {}

function unavailable(
  operation: PdfWorkerUnavailable["operation"],
  reason: PdfWorkerUnavailable["reason"],
  cause?: unknown,
) {
  return new PdfWorkerUnavailable({
    operation,
    reason,
    message: `The PDF worker could not make a PDF (${reason}), so the page made it instead. Check the browser in this report for a pattern.`,
    cause,
  });
}

function decodeWorkerResponse(
  response: PdfWorkerResponse,
): Effect.Effect<Blob, PdfJobError | PdfWorkerUnavailable> {
  switch (response.kind) {
    case "ok":
      return Effect.succeed(response.blob);
    case "font-error":
      return Effect.fail(
        new BadgeFontError({
          operation: response.operation,
          reason: response.reason,
          src: response.src,
          cause: response.cause,
        }),
      );
    case "renderer-error":
      if (response.reason === "RendererUnavailable" || response.reason === "DocumentUnavailable") {
        return Effect.fail(unavailable("renderPdf", "ModulesUnavailable", response.cause));
      }

      return Effect.fail(
        new PdfRendererError({
          operation: response.operation,
          reason: response.reason,
          cause: response.cause,
        }),
      );
    case "defect":
      return Effect.sync(() =>
        shouldNeverHappen(
          response.error.message,
          Object.assign(new Error(response.error.message), {
            name: response.error.name,
            stack: response.stack,
          }),
        ),
      );
    default:
      return casesHandled(response);
  }
}

const renderInWorker = Effect.fnUntraced(function* (
  job: PdfJob,
): Effect.fn.Return<Blob, PdfJobError | PdfWorkerUnavailable, Scope.Scope> {
  const worker = yield* Effect.acquireRelease(
    Effect.try({
      try: () => new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module" }),
      catch: (cause) => unavailable("startWorker", "WorkerStartFailed", cause),
    }),
    (started) => Effect.sync(() => started.terminate()),
  );

  const response = yield* Effect.callback<PdfWorkerResponse, PdfWorkerUnavailable>((resume) => {
    worker.addEventListener(
      "message",
      ({ data }: MessageEvent<PdfWorkerResponse>) => resume(Effect.succeed(data)),
      { once: true },
    );
    worker.addEventListener(
      "error",
      (event) => {
        event.preventDefault();
        resume(Effect.fail(unavailable("renderPdf", "WorkerCrashed", event)));
      },
      { once: true },
    );
    worker.addEventListener(
      "messageerror",
      (event) => resume(Effect.fail(unavailable("renderPdf", "WorkerCrashed", event))),
      { once: true },
    );

    try {
      worker.postMessage(job, []);
    } catch (cause) {
      resume(Effect.fail(unavailable("postJob", "JobRejected", cause)));
    }
  });

  return yield* decodeWorkerResponse(response);
});

/**
 * Makes a job's PDF without freezing the page by running large jobs in a worker that closes when
 * the job ends or is interrupted, falling back to the page if the worker cannot run.
 *
 * @returns The generated PDF Blob, or fails with `PdfJobError` (`BadgeFontError | PdfRendererError`) as the generator would on the page.
 */
export function generatePdfJob(
  job: PdfJob,
  renderOnPage: typeof renderPdfJob = renderPdfJob,
): Effect.Effect<Blob, PdfJobError> {
  if (job.props.participants.length < WORKER_MIN_PARTICIPANTS || typeof Worker === "undefined") {
    return renderOnPage(job);
  }

  return renderInWorker(job).pipe(
    Effect.scoped,
    Effect.catchTag("PdfWorkerUnavailable", (failure) =>
      Effect.sync(() => reportUnexpectedError(failure)).pipe(Effect.andThen(renderOnPage(job))),
    ),
  );
}
