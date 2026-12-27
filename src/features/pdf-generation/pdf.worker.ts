import { Effect } from "effect";
import { answerPdfJob } from "@/features/pdf-generation/pdf-job";
import type { PdfJob, PdfWorkerResponse } from "@/features/pdf-generation/pdf-job";

type WorkerScope = {
  addEventListener: (type: "message", listener: (event: MessageEvent<PdfJob>) => void) => void;
  postMessage: (message: PdfWorkerResponse, transfer: Transferable[]) => void;
};

// SAFETY: this module only runs as the page's dedicated PDF worker.
// eslint-disable-next-line typescript/no-unsafe-type-assertion -- the worker scope is intentionally narrower than globalThis.
const workerScope = globalThis as WorkerScope;

/** Posts the response back, or rethrows on a macrotask so the browser surfaces a worker "error" event. */
function postResponse(response: PdfWorkerResponse): void {
  try {
    workerScope.postMessage(response, []);
  } catch (cause) {
    setTimeout(() => {
      throw cause;
    });
  }
}

workerScope.addEventListener("message", (event) => {
  Effect.runFork(
    answerPdfJob(event.data).pipe(
      Effect.tap((response) => Effect.sync(() => postResponse(response))),
    ),
  );
});
