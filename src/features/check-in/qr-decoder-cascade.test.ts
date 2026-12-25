import { expect, it } from "@effect/vitest";
import { Effect, Fiber, Result } from "effect";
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

/** Lets a scan run until it ends or waits for more frames. */
const settle = Effect.promise(
  () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    }),
);

/** Opens a cascade over test decoders and scans `frames` in order, one per decoder call, until the test ends. */
const scanWith = Effect.fnUntraced(function* (
  behaviours: Partial<Record<Level, LevelBehaviour>>,
  frames: string[],
) {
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

  const fiber = yield* Effect.forkScoped(program, { startImmediately: true });

  return {
    fiber,
    reports,
    created,
    released,
    outcomes,
    failLevel: (name: Level, failure: QrDecoderError) => {
      const handler = failureHandlers.get(name) ?? shouldNeverHappen(`${name} was never created`);

      handler(failure);
    },
  };
});

function values(outcomes: FrameOutcome[]) {
  return outcomes.map((outcome) =>
    Result.match(outcome, {
      onSuccess: (value) => value,
      onFailure: (error) => error.reason,
    }),
  );
}

function failureOf<E>(fiber: Fiber.Fiber<never, E>) {
  return Effect.flip(Fiber.join(fiber));
}

it.effect("decoded frames pass through the first decoder without reports or fallbacks", () =>
  Effect.gen(function* () {
    const scan = yield* scanWith({}, ["frame-1", "frame-2"]);

    yield* settle;

    expect(values(scan.outcomes)).toEqual(["worker:frame-1", "worker:frame-2"]);
    expect(scan.reports).toEqual([]);
    expect(scan.created).toEqual(["worker"]);
  }),
);

it.effect("no supported decoder fails with NoneSupported", () =>
  Effect.gen(function* () {
    const scan = yield* scanWith(
      {
        worker: { kind: "unsupported" },
        mainThread: { kind: "unsupported" },
        native: { kind: "unsupported" },
      },
      ["frame"],
    );

    expect((yield* failureOf(scan.fiber)).reason).toBe("NoneSupported");
    expect(scan.outcomes).toEqual([]);
  }),
);

it.effect(
  "a first decoder whose constructor throws a defect is reported and skipped instead of throwing",
  () =>
    Effect.gen(function* () {
      const defect = new Error("BarcodeDetector polyfill exploded");

      const scan = yield* scanWith({ worker: { kind: "throws-on-create", error: defect } }, [
        "frame",
      ]);

      yield* settle;

      expect(values(scan.outcomes)).toEqual(["mainThread:frame"]);
      expect(scan.reports).toEqual([defect]);
      expect(scan.created).toEqual(["mainThread"]);
    }),
);

it.effect(
  "a fallback decoder whose constructor throws a defect is reported and the next decoder takes over",
  () =>
    Effect.gen(function* () {
      const defect = new Error("BarcodeDetector polyfill exploded");

      const scan = yield* scanWith(
        {
          worker: { kind: "fails-on-create", failure: crashedWorker },
          mainThread: { kind: "throws-on-create", error: defect },
        },
        ["frame"],
      );

      yield* settle;

      expect(values(scan.outcomes)).toEqual(["native:frame"]);
      expect(scan.reports).toEqual([crashedWorker, defect]);
      expect(scan.created).toEqual(["worker", "native"]);
      expect(scan.released).toEqual(["worker"]);
    }),
);

it.effect("when every remaining constructor throws, the cascade fails with AllFailed", () =>
  Effect.gen(function* () {
    const defect = new Error("constructor exploded");

    const scan = yield* scanWith(
      {
        worker: { kind: "fails-on-create", failure: crashedWorker },
        mainThread: { kind: "throws-on-create", error: defect },
        native: { kind: "throws-on-create", error: defect },
      },
      ["frame"],
    );

    expect((yield* failureOf(scan.fiber)).reason).toBe("AllFailed");
    expect(scan.reports).toEqual([crashedWorker, defect, defect]);
    expect(scan.released).toEqual(["worker"]);
  }),
);

it.effect(
  "a decoder whose detect throws on its first frame is reported and replaced by the next decoder on the next frame",
  () =>
    Effect.gen(function* () {
      const canvasDefect = new RangeError("Out of memory at ImageData creation");

      const scan = yield* scanWith(
        {
          worker: { kind: "throws-on-detect", error: canvasDefect },
          mainThread: { kind: "detects-with", detect: () => Effect.die(canvasDefect) },
        },
        ["frame-1", "frame-2", "frame-3"],
      );

      yield* settle;

      expect(values(scan.outcomes)).toEqual(["native:frame-3"]);
      expect(scan.reports).toEqual([canvasDefect, canvasDefect]);
      expect(scan.created).toEqual(["worker", "mainThread", "native"]);
      expect(scan.released).toEqual(["worker", "mainThread"]);
    }),
);

it.effect(
  "a last decoder whose detect throws ends the cascade with AllFailed and one report per decoder",
  () =>
    Effect.gen(function* () {
      const canvasDefect = new RangeError("Out of memory at ImageData creation");

      const scan = yield* scanWith(
        {
          worker: { kind: "throws-on-detect", error: canvasDefect },
          mainThread: { kind: "throws-on-detect", error: canvasDefect },
          native: { kind: "throws-on-detect", error: canvasDefect },
        },
        ["frame-1", "frame-2", "frame-3", "frame-4"],
      );

      expect((yield* failureOf(scan.fiber)).reason).toBe("AllFailed");
      expect(scan.outcomes).toEqual([]);
      expect(scan.reports).toEqual([canvasDefect, canvasDefect, canvasDefect]);
      expect(scan.released).toEqual(["worker", "mainThread", "native"]);
    }),
);

it.effect(
  "interrupting the cascade mid-frame releases the open decoder, and a later failure is neither reported nor followed by a fallback",
  () =>
    Effect.gen(function* () {
      const scan = yield* scanWith(
        { worker: { kind: "detects-with", detect: () => Effect.never } },
        ["frame"],
      );

      yield* settle;
      yield* Fiber.interrupt(scan.fiber);
      scan.failLevel("worker", crashedWorker);
      yield* settle;

      expect(scan.outcomes).toEqual([]);
      expect(scan.reports).toEqual([]);
      expect(scan.created).toEqual(["worker"]);
      expect(scan.released).toEqual(["worker"]);
    }),
);
