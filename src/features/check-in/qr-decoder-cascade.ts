import { Result } from "effect";
import { QrDecoderError } from "@/features/check-in/qr-decoder-protocol";
import type { QrDetectOutcome } from "@/features/check-in/qr-decoder-protocol";

/** One QR decoder: `detect` decodes a frame of `Source`, and `dispose` releases the decoder's resources. */
export type QrDetector<Source> = {
  detect: (source: Source) => Promise<QrDetectOutcome>;
  dispose: () => void;
};

/** Called once a decoder can no longer decode, with the failure that stopped it. */
export type DecoderFailureHandler = (failure: QrDecoderError) => void;

/** Creates a decoder that calls `onFailure` once it fails, or returns `null` when this browser cannot run it. */
export type QrDetectorFactory<Source> = (
  onFailure: DecoderFailureHandler,
) => QrDetector<Source> | null;

/** Decoder factories in fallback order, with the sinks for unexpected failures and for running out of decoders. */
export type QrDecoderCascadeOptions<Source> = {
  worker: QrDetectorFactory<Source>;
  mainThread: QrDetectorFactory<Source>;
  native: QrDetectorFactory<Source>;
  /** Sink for each decoder failure and each defect a factory or `detect` throws. */
  report: (cause: unknown) => void;
  /** Callback run once, when the last decoder fails and no fallback remains. */
  onFatalFailure: () => void;
};

/**
 * Decodes with the worker decoder, falling back to the main-thread and then the native decoder
 * when one fails. A decoder whose factory or `detect` throws is reported as a defect and skipped.
 * After `dispose`, failures are neither reported nor followed by a fallback.
 *
 * @returns The cascade, or `null` when no decoder can be created. Its `detect` fails with
 * `DecoderCrashed` for a frame whose decoder threw, and with `Unavailable` once every decoder
 * has failed.
 */
export function createCascadeQrDetector<Source>({
  worker,
  mainThread,
  native,
  report,
  onFatalFailure,
}: QrDecoderCascadeOptions<Source>): QrDetector<Source> | null {
  let inner: QrDetector<Source> | null = null;
  let fatallyFailed = false;
  let disposed = false;

  function fatal() {
    if (fatallyFailed) return;

    fatallyFailed = true;
    inner?.dispose();
    inner = null;
    onFatalFailure();
  }

  function replaceInner(next: QrDetector<Source> | null) {
    inner?.dispose();
    inner = next;
  }

  function createLevel(
    create: QrDetectorFactory<Source>,
    fallback: () => void,
  ): QrDetector<Source> | null {
    let failed = false;

    function fail(cause: unknown) {
      if (disposed || failed) return;

      failed = true;
      report(cause);
      fallback();
    }

    let created: QrDetector<Source> | null;

    try {
      created = create(fail);
    } catch (cause) {
      report(cause);

      return null;
    }

    if (!created) return null;

    const detector = created;

    return {
      async detect(source) {
        try {
          return await detector.detect(source);
        } catch (cause) {
          fail(cause);

          return Result.fail(
            new QrDecoderError({
              operation: "detect",
              decoder: "cascade",
              reason: "DecoderCrashed",
              message: "The QR decoder failed unexpectedly. Scanning switches to the next decoder.",
              cause,
            }),
          );
        }
      },
      dispose() {
        detector.dispose();
      },
    };
  }

  function fallbackToNative() {
    replaceInner(createLevel(native, fatal));

    if (!inner) fatal();
  }

  function fallbackToMainThread() {
    replaceInner(createLevel(mainThread, fallbackToNative));

    if (!inner) fallbackToNative();
  }

  inner = createLevel(worker, fallbackToMainThread);

  inner ??= createLevel(mainThread, fallbackToNative);

  inner ??= createLevel(native, fatal);

  if (!inner) return null;

  return {
    detect(source) {
      const current = inner;

      if (!current) {
        return Promise.resolve(
          Result.fail(
            new QrDecoderError({
              operation: "detect",
              decoder: "cascade",
              reason: "Unavailable",
              message: "No QR decoder is available. Reopen the scanner to try again.",
            }),
          ),
        );
      }

      return current.detect(source);
    },
    dispose() {
      disposed = true;
      inner?.dispose();
      inner = null;
    },
  };
}
