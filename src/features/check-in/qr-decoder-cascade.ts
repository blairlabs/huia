import { Data, Deferred, Effect, Exit, Scope } from "effect";
import { QrDecoderError } from "@/features/check-in/qr-decoder-protocol";

/** One QR decoder: `detect` decodes a frame of `Source`. The decoder's resources belong to the scope it was created in. */
export type QrDetector<Source> = {
  detect: (source: Source) => Effect.Effect<string | null, QrDecoderError>;
};

/** Called once a decoder can no longer decode, with the failure that stopped it. */
export type DecoderFailureHandler = (failure: QrDecoderError) => void;

/** Creates a decoder in the current scope that calls `onFailure` once it fails, or `null` when this browser cannot run it. */
export type QrDetectorFactory<Source> = (
  onFailure: DecoderFailureHandler,
) => Effect.Effect<QrDetector<Source> | null, never, Scope.Scope>;

/** Decoder factories in fallback order, with the sink for unexpected failures. */
export type QrDecoderCascadeOptions<Source> = {
  worker: QrDetectorFactory<Source>;
  mainThread: QrDetectorFactory<Source>;
  native: QrDetectorFactory<Source>;
  /** Sink for each decoder failure and each defect a factory or `detect` throws. */
  report: (cause: unknown) => void;
};

/** Expected failure when no decoder can run: none is supported in this browser, or every decoder has failed. */
export class QrDecodersUnavailable extends Data.TaggedError("QrDecodersUnavailable")<{
  readonly operation: "openQrDecoderCascade" | "runQrDecoderCascade";
  readonly reason: "NoneSupported" | "AllFailed";
  readonly message: string;
}> {}

/** Decoders opened by `openQrDecoderCascade`, ready to scan with. */
export type QrDecoderCascade<Source> = {
  /**
   * Runs `scan` with the current decoder; call it once. When that decoder fails, its scope closes, the failure is
   * reported, and `scan` restarts with the next decoder.
   *
   * @returns Never succeeds. Fails with `QrDecodersUnavailable` (`AllFailed`) once every decoder has
   * failed, or with `scan`'s own failure.
   */
  run: <E>(
    scan: (detector: QrDetector<Source>) => Effect.Effect<never, E>,
  ) => Effect.Effect<never, E | QrDecodersUnavailable>;
};

type OpenLevel<Source> = {
  detector: QrDetector<Source>;
  failed: Deferred.Deferred<unknown>;
  scope: Scope.Closeable;
};

function openLevel<Source>(
  parent: Scope.Scope,
  create: QrDetectorFactory<Source>,
  report: (cause: unknown) => void,
): Effect.Effect<OpenLevel<Source> | null> {
  return Effect.gen(function* () {
    const scope = yield* Scope.fork(parent);
    const failed = Deferred.makeUnsafe<unknown>();

    const fail = (cause: unknown) => {
      Deferred.doneUnsafe(failed, Effect.succeed(cause));
    };

    const created = yield* Effect.suspend(() => create(fail)).pipe(
      Scope.provide(scope),
      Effect.catchDefect((cause) =>
        Effect.sync(() => {
          report(cause);

          return null;
        }),
      ),
    );

    if (!created) {
      yield* Scope.close(scope, Exit.void);

      return null;
    }

    return {
      scope,
      failed,
      detector: {
        detect: (source) =>
          Effect.suspend(() => created.detect(source)).pipe(
            Effect.catchDefect((cause) => {
              fail(cause);

              return Effect.fail(
                new QrDecoderError({
                  operation: "detect",
                  decoder: "cascade",
                  reason: "DecoderCrashed",
                  message:
                    "The QR decoder failed unexpectedly. Scanning switches to the next decoder.",
                  cause,
                }),
              );
            }),
          ),
      },
    };
  });
}

/**
 * Opens the worker decoder, falling back to the main-thread and then the native decoder when one
 * cannot run. A factory that throws is reported as a defect and skipped. Each decoder lives in its
 * own child of the current scope, so closing that scope releases whichever decoder is open.
 *
 * @returns The cascade, or fails with `QrDecodersUnavailable` (`NoneSupported`) when no decoder can
 * be created.
 */
export function openQrDecoderCascade<Source>({
  worker,
  mainThread,
  native,
  report,
}: QrDecoderCascadeOptions<Source>): Effect.Effect<
  QrDecoderCascade<Source>,
  QrDecodersUnavailable,
  Scope.Scope
> {
  return Effect.gen(function* () {
    const parent = yield* Scope.Scope;
    const remaining = [worker, mainThread, native];

    const openNext = Effect.gen(function* () {
      for (let create = remaining.shift(); create; create = remaining.shift()) {
        const level = yield* openLevel(parent, create, report);

        if (level) return level;
      }

      return null;
    });

    const first = yield* openNext;

    if (!first) {
      return yield* Effect.fail(
        new QrDecodersUnavailable({
          operation: "openQrDecoderCascade",
          reason: "NoneSupported",
          message: "No QR decoder can run in this browser.",
        }),
      );
    }

    return {
      run: (scan) =>
        Effect.gen(function* () {
          let level: OpenLevel<Source> | null = first;

          while (level) {
            const cause = yield* Effect.raceFirst(
              Deferred.await(level.failed),
              scan(level.detector),
            );

            report(cause);
            yield* Scope.close(level.scope, Exit.void);
            level = yield* openNext;
          }

          return yield* Effect.fail(
            new QrDecodersUnavailable({
              operation: "runQrDecoderCascade",
              reason: "AllFailed",
              message: "No QR decoder is available because every decoder has failed.",
            }),
          );
        }),
    };
  });
}
