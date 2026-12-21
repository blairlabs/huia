import { Effect, Fiber, Result } from "effect";
import { expect, test } from "vite-plus/test";
import { openQrDecoderCascade } from "@/features/check-in/qr-decoder-cascade";
import type {
  DecoderFailureHandler,
  QrDetector,
  QrDetectorFactory,
} from "@/features/check-in/qr-decoder-cascade";
import { QrDecoderError } from "@/features/check-in/qr-decoder-protocol";
import { shouldNeverHappen } from "@/shared/defects";

type Level = "worker" | "mainThread" | "native";

type LevelBehaviour =
  | { kind: "decodes" }
  | { kind: "unsupported" }
  | { kind: "throws-on-create"; error: Error }
  | { kind: "fails-on-create"; failure: QrDecoderError }
  | { kind: "throws-on-detect"; error: Error }
  | { kind: "detects-with"; detect: () => Effect.Effect<string | null, QrDecoderError> };

type FrameOutcome = Result.Result<string | null, QrDecoderError>;

const crashedWorker = new QrDecoderError({
  operation: "decodeFrame",
  decoder: "worker",
  reason: "WorkerCrashed",
  message: "The QR decoder worker crashed. Scanning falls back to the main thread.",
});

/** Opens a cascade over test decoders and scans `frames` in order, one per decoder call. */
function scanWith(behaviours: Partial<Record<Level, LevelBehaviour>>, frames: string[]) {
  const reports: unknown[] = [];
  const created: Level[] = [];
  const released: Level[] = [];
  const outcomes: FrameOutcome[] = [];
  const failureHandlers = new Map<Level, DecoderFailureHandler>();
  const remainingFrames = [...frames];

  function level(name: Level): QrDetectorFactory<string> {
    return (onFailure) =>
      Effect.gen(function* () {
        const behaviour = behaviours[name] ?? { kind: "decodes" };

        if (behaviour.kind === "unsupported") return null;

        if (behaviour.kind === "throws-on-create") throw behaviour.error;

        created.push(name);
        failureHandlers.set(name, onFailure);
        yield* Effect.addFinalizer(() => Effect.sync(() => released.push(name)));

        if (behaviour.kind === "fails-on-create") onFailure(behaviour.failure);

        const detector: QrDetector<string> = {
          detect(source) {
            switch (behaviour.kind) {
              case "decodes":
              case "fails-on-create":
                return Effect.succeed(`${name}:${source}`);
              case "throws-on-detect":
                throw behaviour.error;
              case "detects-with":
                return behaviour.detect();
            }
          },
        };

        return detector;
      });
  }

  const program = Effect.scoped(
    Effect.gen(function* () {
      const cascade = yield* openQrDecoderCascade({
        worker: level("worker"),
        mainThread: level("mainThread"),
        native: level("native"),
        report: (cause) => reports.push(cause),
      });

      return yield* cascade.run((detector) =>
        Effect.gen(function* () {
          for (let frame = remainingFrames.shift(); frame; frame = remainingFrames.shift()) {
            outcomes.push(yield* Effect.result(detector.detect(frame)));
            yield* Effect.yieldNow;
          }

          return yield* Effect.never;
        }),
      );
    }),
  );

  const fiber = Effect.runFork(program);

  return {
    fiber,
    reports,
    created,
    released,
    outcomes,
    /** Lets the program run until it ends or waits for more frames. */
    settle: () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      }),
    failLevel: (name: Level, failure: QrDecoderError) => {
      const handler = failureHandlers.get(name) ?? shouldNeverHappen(`${name} was never created`);

      handler(failure);
    },
  };
}

function values(outcomes: FrameOutcome[]) {
  return outcomes.map((outcome) =>
    Result.match(outcome, {
      onSuccess: (value) => value,
      onFailure: (error) => error.reason,
    }),
  );
}

function failureOf<E>(fiber: Fiber.Fiber<unknown, E>) {
  return Effect.runPromise(Effect.flip(Fiber.join(fiber)));
}

test("decoded frames pass through the first decoder without reports or fallbacks", async () => {
  const scan = scanWith({}, ["frame-1", "frame-2"]);

  await scan.settle();

  expect(values(scan.outcomes)).toEqual(["worker:frame-1", "worker:frame-2"]);
  expect(scan.reports).toEqual([]);
  expect(scan.created).toEqual(["worker"]);
});

test("no supported decoder fails with NoneSupported", async () => {
  const scan = scanWith(
    {
      worker: { kind: "unsupported" },
      mainThread: { kind: "unsupported" },
      native: { kind: "unsupported" },
    },
    ["frame"],
  );

  expect((await failureOf(scan.fiber)).reason).toBe("NoneSupported");
  expect(scan.outcomes).toEqual([]);
});

test("a first decoder whose constructor throws a defect is reported and skipped instead of throwing", async () => {
  const defect = new Error("BarcodeDetector polyfill exploded");
  const scan = scanWith({ worker: { kind: "throws-on-create", error: defect } }, ["frame"]);

  await scan.settle();

  expect(values(scan.outcomes)).toEqual(["mainThread:frame"]);
  expect(scan.reports).toEqual([defect]);
  expect(scan.created).toEqual(["mainThread"]);
});

test("a fallback decoder whose constructor throws a defect is reported and the next decoder takes over", async () => {
  const defect = new Error("BarcodeDetector polyfill exploded");

  const scan = scanWith(
    {
      worker: { kind: "fails-on-create", failure: crashedWorker },
      mainThread: { kind: "throws-on-create", error: defect },
    },
    ["frame"],
  );

  await scan.settle();

  expect(values(scan.outcomes)).toEqual(["native:frame"]);
  expect(scan.reports).toEqual([crashedWorker, defect]);
  expect(scan.created).toEqual(["worker", "native"]);
  expect(scan.released).toEqual(["worker"]);
});

test("when every remaining constructor throws, the cascade fails with AllFailed", async () => {
  const defect = new Error("constructor exploded");

  const scan = scanWith(
    {
      worker: { kind: "fails-on-create", failure: crashedWorker },
      mainThread: { kind: "throws-on-create", error: defect },
      native: { kind: "throws-on-create", error: defect },
    },
    ["frame"],
  );

  expect((await failureOf(scan.fiber)).reason).toBe("AllFailed");
  expect(scan.reports).toEqual([crashedWorker, defect, defect]);
  expect(scan.released).toEqual(["worker"]);
});

test("a decoder whose detect throws on its first frame is reported and replaced by the next decoder on the next frame", async () => {
  const canvasDefect = new RangeError("Out of memory at ImageData creation");

  const scan = scanWith(
    {
      worker: { kind: "throws-on-detect", error: canvasDefect },
      mainThread: { kind: "detects-with", detect: () => Effect.die(canvasDefect) },
    },
    ["frame-1", "frame-2", "frame-3"],
  );

  await scan.settle();

  expect(values(scan.outcomes)).toEqual(["native:frame-3"]);
  expect(scan.reports).toEqual([canvasDefect, canvasDefect]);
  expect(scan.created).toEqual(["worker", "mainThread", "native"]);
  expect(scan.released).toEqual(["worker", "mainThread"]);
});

test("a last decoder whose detect throws ends the cascade with AllFailed and one report per decoder", async () => {
  const canvasDefect = new RangeError("Out of memory at ImageData creation");

  const scan = scanWith(
    {
      worker: { kind: "throws-on-detect", error: canvasDefect },
      mainThread: { kind: "throws-on-detect", error: canvasDefect },
      native: { kind: "throws-on-detect", error: canvasDefect },
    },
    ["frame-1", "frame-2", "frame-3", "frame-4"],
  );

  expect((await failureOf(scan.fiber)).reason).toBe("AllFailed");
  expect(scan.outcomes).toEqual([]);
  expect(scan.reports).toEqual([canvasDefect, canvasDefect, canvasDefect]);
  expect(scan.released).toEqual(["worker", "mainThread", "native"]);
});

test("interrupting the cascade releases the open decoder, and a later failure is neither reported nor followed by a fallback", async () => {
  const scan = scanWith({}, []);

  await scan.settle();
  await Effect.runPromise(Fiber.interrupt(scan.fiber));
  scan.failLevel("worker", crashedWorker);
  await scan.settle();

  expect(scan.released).toEqual(["worker"]);
  expect(scan.reports).toEqual([]);
  expect(scan.created).toEqual(["worker"]);
});

test("interrupting the cascade mid-frame stops the frame without a report", async () => {
  const scan = scanWith({ worker: { kind: "detects-with", detect: () => Effect.never } }, [
    "frame",
  ]);

  await scan.settle();
  await Effect.runPromise(Fiber.interrupt(scan.fiber));

  expect(scan.outcomes).toEqual([]);
  expect(scan.reports).toEqual([]);
  expect(scan.released).toEqual(["worker"]);
});
