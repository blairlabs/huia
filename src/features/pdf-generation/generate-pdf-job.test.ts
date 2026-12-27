import { expect, it, vi } from "@effect/vitest";
import { Cause, Effect, Exit, Fiber } from "effect";
import { BadgeFontError } from "@/features/badges/badge-text-metrics";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";
import {
  WORKER_MIN_PARTICIPANTS,
  generatePdfJob,
} from "@/features/pdf-generation/generate-pdf-job";
import { answerPdfJob } from "@/features/pdf-generation/pdf-job";
import type { PdfJob, PdfJobError, PdfWorkerResponse } from "@/features/pdf-generation/pdf-job";
import { PdfRendererError } from "@/lib/pdf-renderer";

const PAGE_PDF = new Blob(["made on the page"]);
const WORKER_PDF = new Blob(["made in the worker"]);

function badgesFor(count: number): PdfJob {
  return {
    kind: "badges",
    props: {
      participants: Array.from({ length: count }, () => undefined),
      branding: { logo: null, sponsorLogos: [] },
      config: DEFAULT_BADGE_CONFIG,
    },
  };
}

const LARGE_JOB = badgesFor(WORKER_MIN_PARTICIPANTS);

type FakeWorker = {
  dispatch: (type: "error" | "messageerror") => void;
  respond: (response: PdfWorkerResponse) => void;
};

/** Stubs a browser whose PDF worker does what `onJob` says once it is sent a job. */
function stubBrowser(onJob: (worker: FakeWorker) => void) {
  const terminate = vi.fn<() => void>();

  vi.stubGlobal(
    "Worker",
    class extends EventTarget {
      terminate = terminate;

      postMessage() {
        onJob({
          dispatch: (type) => this.dispatchEvent(new Event(type)),
          respond: (data) => this.dispatchEvent(new MessageEvent("message", { data })),
        });
      }
    },
  );

  return { terminate };
}

/** Stubs a worker that replies with the `answerPdfJob` encoding of `render`. */
const stubWorkerOutcome = Effect.fnUntraced(function* (render: Effect.Effect<Blob, PdfJobError>) {
  const response = yield* answerPdfJob(LARGE_JOB, () => render);

  return stubBrowser((worker) => worker.respond(response));
});

function renderOnPage() {
  return vi.fn<() => Effect.Effect<Blob>>(() => Effect.succeed(PAGE_PDF));
}

it.effect("a large job is made in a worker, which is then closed", () =>
  Effect.gen(function* () {
    const page = renderOnPage();
    const { terminate } = yield* stubWorkerOutcome(Effect.succeed(WORKER_PDF));

    expect(yield* generatePdfJob(LARGE_JOB, page)).toBe(WORKER_PDF);
    expect(terminate).toHaveBeenCalledOnce();
    expect(page).not.toHaveBeenCalled();
  }),
);

it.effect("a job below the cut-off is made on the page without starting a worker", () =>
  Effect.gen(function* () {
    const onJob = vi.fn<() => void>();
    stubBrowser(onJob);

    const pdf = yield* generatePdfJob(badgesFor(WORKER_MIN_PARTICIPANTS - 1), renderOnPage());

    expect(pdf).toBe(PAGE_PDF);
    expect(onJob).not.toHaveBeenCalled();
  }),
);

it.effect.each<[string, (worker: FakeWorker) => void]>([
  ["crashes", (worker) => worker.dispatch("error")],
  ["sends a message that cannot be read", (worker) => worker.dispatch("messageerror")],
  [
    "cannot be sent the job",
    () => {
      throw new DOMException("could not be cloned", "DataCloneError");
    },
  ],
])("the page makes the PDF when the worker %s", ([, onJob]) =>
  Effect.gen(function* () {
    const { terminate } = stubBrowser(onJob);

    expect(yield* generatePdfJob(LARGE_JOB, renderOnPage())).toBe(PAGE_PDF);
    expect(terminate).toHaveBeenCalledOnce();
  }),
);

it.effect.each([
  [
    "renderer module",
    new PdfRendererError({
      operation: "loadRenderer",
      reason: "RendererUnavailable",
      cause: new TypeError("Failed to fetch dynamically imported module"),
    }),
  ],
  [
    "document module",
    new PdfRendererError({
      operation: "loadBadgeDoc",
      reason: "DocumentUnavailable",
      cause: new TypeError("Failed to fetch dynamically imported module"),
    }),
  ],
] as const)("the page makes the PDF when the worker cannot load the %s", ([, error]) =>
  Effect.gen(function* () {
    const { terminate } = yield* stubWorkerOutcome(Effect.fail(error));

    expect(yield* generatePdfJob(LARGE_JOB, renderOnPage())).toBe(PAGE_PDF);
    expect(terminate).toHaveBeenCalledOnce();
  }),
);

it.effect("the page makes the PDF when the browser refuses to start a worker", () =>
  Effect.gen(function* () {
    vi.stubGlobal(
      "Worker",
      vi.fn<() => never>(function refuse() {
        throw new DOMException("blocked", "SecurityError");
      }),
    );

    expect(yield* generatePdfJob(LARGE_JOB, renderOnPage())).toBe(PAGE_PDF);
  }),
);

it.effect("the page makes the PDF in a runtime without Web Workers", () =>
  Effect.gen(function* () {
    vi.stubGlobal("Worker", undefined);

    expect(yield* generatePdfJob(LARGE_JOB, renderOnPage())).toBe(PAGE_PDF);
  }),
);

it.effect.each([
  [
    "a font the server does not have",
    new BadgeFontError({ operation: "fetchFontBytes", reason: "HttpStatus", src: "/geist.woff" }),
    undefined,
  ],
  [
    "a font that cannot be fetched",
    new BadgeFontError({
      operation: "fetchFontBytes",
      reason: "Network",
      src: "/geist.woff",
      cause: new TypeError("Failed to fetch"),
    }),
    { name: "TypeError", message: "Failed to fetch" },
  ],
  [
    "a PDF that cannot be drawn",
    new PdfRendererError({
      operation: "renderPdf",
      reason: "RenderFailed",
      cause: new Error("Unknown font format"),
    }),
    { name: "Error", message: "Unknown font format" },
  ],
] as const)("%s fails once on the page as it did in the worker", ([, failure, cause]) =>
  Effect.gen(function* () {
    const page = renderOnPage();
    const { terminate } = yield* stubWorkerOutcome(Effect.fail(failure));

    const relayed = yield* Effect.flip(generatePdfJob(LARGE_JOB, page));

    expect(relayed).toBeInstanceOf(failure.constructor);
    expect(relayed).toMatchObject({ operation: failure.operation, reason: failure.reason });
    expect(relayed.cause).toEqual(cause);
    expect(terminate).toHaveBeenCalledOnce();
    expect(page).not.toHaveBeenCalled();
  }),
);

it.effect(
  "a defect in the worker is a defect on the page with its stack and does not run the job again",
  () =>
    Effect.gen(function* () {
      const page = renderOnPage();
      const defect = new TypeError("does not fit on A4");
      const { terminate } = yield* stubWorkerOutcome(Effect.die(defect));

      const exit = yield* Effect.exit(generatePdfJob(LARGE_JOB, page));

      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toMatchObject({
        message: "does not fit on A4",
        cause: { name: "TypeError", message: "does not fit on A4", stack: defect.stack },
      });
      expect(terminate).toHaveBeenCalledOnce();
      expect(page).not.toHaveBeenCalled();
    }),
);

it.effect("interrupting a large job closes its worker", () =>
  Effect.gen(function* () {
    const page = renderOnPage();
    const { terminate } = stubBrowser(() => {});

    const pending = yield* Effect.forkChild(generatePdfJob(LARGE_JOB, page), {
      startImmediately: true,
    });

    yield* Fiber.interrupt(pending);

    expect(terminate).toHaveBeenCalledOnce();
    expect(page).not.toHaveBeenCalled();
  }),
);
