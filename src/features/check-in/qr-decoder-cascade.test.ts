import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { createCascadeQrDetector } from "@/features/check-in/qr-decoder-cascade";
import type {
  DecoderFailureHandler,
  QrDetector,
  QrDetectorFactory,
} from "@/features/check-in/qr-decoder-cascade";
import { QrDecoderError } from "@/features/check-in/qr-decoder-protocol";
import type { QrDetectOutcome } from "@/features/check-in/qr-decoder-protocol";
import { shouldNeverHappen } from "@/shared/defects";

type Level = "worker" | "mainThread" | "native";

type LevelBehaviour =
  | { kind: "decodes" }
  | { kind: "throws-on-create"; error: Error }
  | { kind: "throws-on-detect"; error: Error }
  | { kind: "detects-with"; detect: () => Promise<QrDetectOutcome> };

function cascadeWith(behaviours: Partial<Record<Level, LevelBehaviour>> = {}) {
  const reports: unknown[] = [];
  const created: Level[] = [];
  const disposed: Level[] = [];
  const failureHandlers = new Map<Level, DecoderFailureHandler>();
  let fatalFailures = 0;

  function level(name: Level): QrDetectorFactory<string> {
    return (onFailure) => {
      const behaviour = behaviours[name] ?? { kind: "decodes" };

      if (behaviour.kind === "throws-on-create") throw behaviour.error;

      created.push(name);
      failureHandlers.set(name, onFailure);

      const detector: QrDetector<string> = {
        detect(source) {
          switch (behaviour.kind) {
            case "decodes":
              return Promise.resolve(Result.succeed(`${name}:${source}`));
            case "throws-on-detect":
              throw behaviour.error;
            case "detects-with":
              return behaviour.detect();
          }
        },
        dispose() {
          disposed.push(name);
        },
      };

      return detector;
    };
  }

  const cascade = createCascadeQrDetector({
    worker: level("worker"),
    mainThread: level("mainThread"),
    native: level("native"),
    report: (cause) => reports.push(cause),
    onFatalFailure: () => {
      fatalFailures += 1;
    },
  });

  return {
    cascade,
    reports,
    created,
    disposed,
    fatalFailures: () => fatalFailures,
    failLevel: (name: Level, failure: QrDecoderError) => {
      const handler = failureHandlers.get(name) ?? shouldNeverHappen(`${name} was never created`);

      handler(failure);
    },
  };
}

function required<Source>(cascade: QrDetector<Source> | null) {
  return cascade ?? shouldNeverHappen("Expected a decoder to be available");
}

function failureReason(outcome: QrDetectOutcome) {
  return Result.match(outcome, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (error) => error.reason,
  });
}

const crashedWorker = new QrDecoderError({
  operation: "decodeFrame",
  decoder: "worker",
  reason: "WorkerCrashed",
  message: "The QR decoder worker crashed. Scanning falls back to the main thread.",
});

test("decoded frames pass through the first decoder without reports or fallbacks", async () => {
  const { cascade, reports, created } = cascadeWith();
  const detector = required(cascade);

  expect(Result.getOrThrow(await detector.detect("frame-1"))).toBe("worker:frame-1");
  expect(Result.getOrThrow(await detector.detect("frame-2"))).toBe("worker:frame-2");
  expect(reports).toEqual([]);
  expect(created).toEqual(["worker"]);
});

test("a first decoder whose constructor throws a defect is reported and skipped instead of throwing", async () => {
  const defect = new Error("BarcodeDetector polyfill exploded");

  const { cascade, reports, created } = cascadeWith({
    worker: { kind: "throws-on-create", error: defect },
  });

  expect(Result.getOrThrow(await required(cascade).detect("frame"))).toBe("mainThread:frame");
  expect(reports).toEqual([defect]);
  expect(created).toEqual(["mainThread"]);
});

test("a fallback decoder whose constructor throws a defect is reported and the next decoder takes over", async () => {
  const defect = new Error("BarcodeDetector polyfill exploded");

  const { cascade, reports, created, failLevel } = cascadeWith({
    mainThread: { kind: "throws-on-create", error: defect },
  });

  const detector = required(cascade);

  failLevel("worker", crashedWorker);

  expect(Result.getOrThrow(await detector.detect("frame"))).toBe("native:frame");
  expect(reports).toEqual([crashedWorker, defect]);
  expect(created).toEqual(["worker", "native"]);
});

test("when every remaining constructor throws, the cascade fails fatally once", async () => {
  const defect = new Error("constructor exploded");

  const { cascade, reports, fatalFailures, failLevel } = cascadeWith({
    mainThread: { kind: "throws-on-create", error: defect },
    native: { kind: "throws-on-create", error: defect },
  });

  const detector = required(cascade);

  failLevel("worker", crashedWorker);

  expect(fatalFailures()).toBe(1);
  expect(reports).toEqual([crashedWorker, defect, defect]);
  expect(failureReason(await detector.detect("frame"))).toBe("Unavailable");
});

test("a decoder whose detect throws on every frame is reported once and replaced by the next decoder", async () => {
  const canvasDefect = new RangeError("Out of memory at ImageData creation");

  const { cascade, reports, created, disposed } = cascadeWith({
    worker: { kind: "throws-on-detect", error: canvasDefect },
    mainThread: {
      kind: "detects-with",
      detect: () => Promise.reject(canvasDefect),
    },
  });

  const detector = required(cascade);

  expect(failureReason(await detector.detect("frame-1"))).toBe("DecoderCrashed");
  expect(failureReason(await detector.detect("frame-2"))).toBe("DecoderCrashed");
  expect(Result.getOrThrow(await detector.detect("frame-3"))).toBe("native:frame-3");
  expect(reports).toEqual([canvasDefect, canvasDefect]);
  expect(created).toEqual(["worker", "mainThread", "native"]);
  expect(disposed).toEqual(["worker", "mainThread"]);
});

test("a last decoder whose detect throws on every frame ends in one fatal failure and one report", async () => {
  const canvasDefect = new RangeError("Out of memory at ImageData creation");

  const { cascade, reports, fatalFailures } = cascadeWith({
    worker: { kind: "throws-on-detect", error: canvasDefect },
    mainThread: { kind: "throws-on-detect", error: canvasDefect },
    native: { kind: "throws-on-detect", error: canvasDefect },
  });

  const detector = required(cascade);

  for (const frame of ["frame-1", "frame-2", "frame-3"]) await detector.detect(frame);

  expect(failureReason(await detector.detect("frame-4"))).toBe("Unavailable");
  expect(failureReason(await detector.detect("frame-5"))).toBe("Unavailable");
  expect(fatalFailures()).toBe(1);
  expect(reports).toEqual([canvasDefect, canvasDefect, canvasDefect]);
});

test("a decoder failure after dispose is not reported and does not create a fallback", () => {
  const { cascade, reports, created, fatalFailures, failLevel } = cascadeWith();

  required(cascade).dispose();
  failLevel("worker", crashedWorker);

  expect(reports).toEqual([]);
  expect(created).toEqual(["worker"]);
  expect(fatalFailures()).toBe(0);
});

test("a frame that throws after dispose is not reported and does not create a fallback", async () => {
  const { promise, reject } = Promise.withResolvers<QrDetectOutcome>();

  const { cascade, reports, created, fatalFailures } = cascadeWith({
    worker: { kind: "detects-with", detect: () => promise },
  });

  const detector = required(cascade);

  const inFlight = detector.detect("frame");
  detector.dispose();
  reject(new Error("video source detached"));

  expect(failureReason(await inFlight)).toBe("DecoderCrashed");
  expect(reports).toEqual([]);
  expect(created).toEqual(["worker"]);
  expect(fatalFailures()).toBe(0);
});
