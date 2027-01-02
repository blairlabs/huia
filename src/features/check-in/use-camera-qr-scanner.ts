import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { Data, Deferred, Effect, Exit, Fiber, Match, Result } from "effect";
import type { Scope } from "effect";
import type * as ZxingReader from "zxing-wasm/reader";
import { QrDecoderError, applyWorkerResponse } from "@/features/check-in/qr-decoder-protocol";
import type {
  PendingQrScan,
  QrDecoderName,
  QrWorkerResponse,
} from "@/features/check-in/qr-decoder-protocol";
import { openQrDecoderCascade } from "@/features/check-in/qr-decoder-cascade";
import type {
  DecoderFailureHandler,
  QrDecodersUnavailable,
  QrDetector,
  QrDetectorFactory,
} from "@/features/check-in/qr-decoder-cascade";
import {
  ZXING_READER_OPTIONS,
  createDecodeFailureTracker,
  locateZxingReaderWasm,
  scanSizeFor,
} from "@/features/check-in/qr-zxing-shared";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { runClientEffect, untilAborted } from "@/lib/run-client-effect";
import { casesHandled } from "@/shared/defects";
import { parseRollingTicketPayload } from "@/shared/rolling-ticket-payload";

type BarcodeDetectorInstance = {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue?: string }[]>;
};

type BarcodeDetectorConstructor = new (options: {
  formats: "qr_code"[];
}) => BarcodeDetectorInstance;

declare global {
  interface Window {
    BarcodeDetector?: BarcodeDetectorConstructor;
  }
}

type VideoFrameCallbackApi = {
  requestVideoFrameCallback: (callback: () => void) => number;
  cancelVideoFrameCallback: (handle: number) => void;
};

const DUPLICATE_SCAN_COOLDOWN_MS = 2500;
const WORKER_SCAN_INTERVAL_MS = 100;
const FIRST_WORKER_ANSWER_TIMEOUT_MS = 15_000;
const WORKER_ANSWER_TIMEOUT_MS = 2000;
const MAIN_THREAD_SCAN_INTERVAL_MS = 200;

function hasVideoFrameCallbackApi(
  video: HTMLVideoElement,
): video is HTMLVideoElement & VideoFrameCallbackApi {
  return (
    typeof video.requestVideoFrameCallback === "function" &&
    typeof video.cancelVideoFrameCallback === "function"
  );
}

function readVideoFrameCallbackApi(video: HTMLVideoElement): VideoFrameCallbackApi | null {
  return hasVideoFrameCallbackApi(video) ? video : null;
}

type ScanSize = {
  width: number;
  height: number;
};

type ScanFrame = { imageData: ImageData; size: ScanSize };

/**
 * Runs a synchronous browser call, failing with the `QrDecoderError` that `classify` returns for an
 * expected exception. An exception `classify` doesn't recognise is a defect.
 */
function tryBrowserCall<A>(
  evaluate: () => A,
  classify: (cause: unknown) => QrDecoderError | null,
): Effect.Effect<A, QrDecoderError> {
  return Effect.sync(evaluate).pipe(
    Effect.catchDefect((cause) => {
      const failure = classify(cause);

      return failure ? Effect.fail(failure) : Effect.die(cause);
    }),
  );
}

function createScanCanvas() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) return null;

  return {
    frame(
      source: HTMLVideoElement,
      decoder: QrDecoderName,
    ): Effect.Effect<ScanFrame | null, QrDecoderError> {
      const size = scanSizeFor(source.videoWidth, source.videoHeight);

      if (!size) return Effect.succeed(null);

      return tryBrowserCall(
        () => {
          if (canvas.width !== size.width) canvas.width = size.width;

          if (canvas.height !== size.height) canvas.height = size.height;

          context.drawImage(source, 0, 0, size.width, size.height);

          return { imageData: context.getImageData(0, 0, size.width, size.height), size };
        },
        (cause) =>
          cause instanceof DOMException
            ? new QrDecoderError({
                operation: "captureFrame",
                decoder,
                reason: "FrameCaptureFailed",
                message:
                  "The camera frame could not be read. Scanning continues with the next frame; inspect the cause for the browser's error.",
                cause,
              })
            : null,
      );
    },
  };
}

function decodeFailure(decoder: QrDecoderName, cause: unknown) {
  return new QrDecoderError({
    operation: "decodeFrame",
    decoder,
    reason: "DecodeFailed",
    message: "A camera frame could not be decoded. Inspect the cause for the decoder's error.",
    cause,
  });
}

/**
 * Tracks a decoder's consecutive decode failures, calling `onFailure` with the last one once they
 * reach `MAX_CONSECUTIVE_DECODE_FAILURES`.
 *
 * @returns A function that runs one decode and records its outcome.
 */
function trackDecodeFailures(decoder: QrDecoderName, onFailure: DecoderFailureHandler) {
  let lastFailure = decodeFailure(decoder, undefined);
  const failureTracker = createDecodeFailureTracker(() => onFailure(lastFailure));

  return <A>(decode: Effect.Effect<A, QrDecoderError>) =>
    decode.pipe(
      Effect.tap(() => Effect.sync(() => failureTracker.reportSuccess())),
      Effect.tapError((failure) =>
        Effect.sync(() => {
          lastFailure = failure;
          failureTracker.reportFailure();
        }),
      ),
    );
}

function constructBarcodeDetector(
  Detector: BarcodeDetectorConstructor,
): Effect.Effect<BarcodeDetectorInstance, QrDecoderError> {
  return tryBrowserCall(
    () => new Detector({ formats: ["qr_code"] }),
    (cause) =>
      cause instanceof TypeError || cause instanceof DOMException
        ? new QrDecoderError({
            operation: "createDetector",
            decoder: "native",
            reason: "DetectorUnsupported",
            message:
              "This browser's barcode detector does not support QR codes. Check the browser named in this report.",
            cause,
          })
        : null,
  );
}

const createNativeQrDetector: QrDetectorFactory<HTMLVideoElement> = Effect.fnUntraced(
  function* (onFailure) {
    const Detector = window.BarcodeDetector;

    if (!Detector) return null;

    const constructed = yield* Effect.result(constructBarcodeDetector(Detector));

    if (Result.isFailure(constructed)) {
      reportUnexpectedError(constructed.failure);

      return null;
    }

    const detector = constructed.success;
    const tracked = trackDecodeFailures("native", onFailure);

    return {
      detect: (source) =>
        tracked(
          Effect.tryPromise({
            try: () => detector.detect(source),
            catch: (cause) => decodeFailure("native", cause),
          }).pipe(Effect.map(([code]) => code?.rawValue ?? null)),
        ),
    };
  },
);

const loadZxingReader: Effect.Effect<typeof ZxingReader, QrDecoderError> = Effect.tryPromise({
  try: async () => {
    const reader = await import("zxing-wasm/reader");
    await reader.prepareZXingModule({
      overrides: { locateFile: locateZxingReaderWasm },
      fireImmediately: true,
    });

    return reader;
  },
  catch: (cause) =>
    new QrDecoderError({
      operation: "initializeDecoder",
      decoder: "main-thread",
      reason: "InitializationFailed",
      message: "The QR decoder could not be loaded. Inspect the cause for the module load error.",
      cause,
    }),
});

const createMainThreadQrDetector: QrDetectorFactory<HTMLVideoElement> = Effect.fnUntraced(
  function* (onFailure) {
    if (typeof WebAssembly === "undefined") return null;

    const scanCanvas = createScanCanvas();

    if (!scanCanvas) return null;

    const reader = yield* Effect.forkScoped(
      loadZxingReader.pipe(Effect.tapError((failure) => Effect.sync(() => onFailure(failure)))),
    );

    const tracked = trackDecodeFailures("main-thread", onFailure);
    let lastDecodeAt = 0;

    return {
      detect: Effect.fnUntraced(function* (source) {
        const now = performance.now();

        if (now - lastDecodeAt < MAIN_THREAD_SCAN_INTERVAL_MS) return null;
        lastDecodeAt = now;

        const frame = yield* scanCanvas.frame(source, "main-thread");

        if (!frame) return null;

        const loaded = yield* Fiber.join(reader);

        return yield* tracked(
          Effect.tryPromise({
            try: () => loaded.readBarcodes(frame.imageData, ZXING_READER_OPTIONS),
            catch: (cause) => decodeFailure("main-thread", cause),
          }).pipe(Effect.map(([code]) => code?.text ?? null)),
        );
      }),
    };
  },
);

function startQrWorker(): Effect.Effect<Worker, QrDecoderError> {
  return tryBrowserCall(
    () => new Worker(new URL("./qr-decoder.worker.ts", import.meta.url), { type: "module" }),
    (cause) =>
      cause instanceof DOMException || cause instanceof TypeError
        ? new QrDecoderError({
            operation: "createDetector",
            decoder: "worker",
            reason: "WorkerStartFailed",
            message:
              "The QR decoder worker could not start. Inspect the cause for the browser's error.",
            cause,
          })
        : null,
  );
}

const createWorkerQrDetector: QrDetectorFactory<HTMLVideoElement> = Effect.fnUntraced(
  function* (onFailure) {
    if (typeof Worker === "undefined" || typeof WebAssembly === "undefined") return null;

    const scanCanvas = createScanCanvas();

    if (!scanCanvas) return null;

    const started = yield* Effect.result(
      Effect.acquireRelease(startQrWorker(), (worker) => Effect.sync(() => worker.terminate())),
    );

    if (Result.isFailure(started)) {
      reportUnexpectedError(started.failure);

      return null;
    }

    const worker = started.success;
    let nextScanId = 0;
    let decoderFailure: QrDecoderError | null = null;
    let hasAnswered = false;
    let useVideoFrame = typeof VideoFrame !== "undefined";
    let lastScanAt = -Infinity;
    const pendingScans = new Map<number, PendingQrScan>();

    function failDecoder(failure: QrDecoderError) {
      if (decoderFailure) return;

      decoderFailure = failure;

      const scans = [...pendingScans.values()];
      pendingScans.clear();

      for (const scan of scans) scan.resolve(Result.fail(failure));

      onFailure(failure);
    }

    worker.addEventListener("message", (event: MessageEvent<QrWorkerResponse>) => {
      const response = event.data;

      if (
        response.type === "decode-result" ||
        (response.type === "decode-failed" && response.reason !== "WorkerUnreadableFrame")
      ) {
        hasAnswered = true;
      }

      const failure = applyWorkerResponse(pendingScans, response);

      if (failure) failDecoder(failure);
    });

    worker.addEventListener("error", (event) => {
      failDecoder(
        new QrDecoderError({
          operation: "decodeFrame",
          decoder: "worker",
          reason: "WorkerCrashed",
          message:
            "The QR decoder worker crashed. Check the browser and release in this report for a pattern across crashes.",
          cause: event,
        }),
      );
    });

    /** Waits for the worker in two halves so suspension can expire only the timer already running. */
    function decodeOnWorker(post: (id: number) => void) {
      return Effect.suspend(() => {
        const id = nextScanId;
        nextScanId += 1;

        const response = Deferred.makeUnsafe<string | null, QrDecoderError>();
        pendingScans.set(id, {
          resolve: (outcome) => Deferred.doneUnsafe(response, Effect.fromResult(outcome)),
        });

        const timeoutMs = hasAnswered ? WORKER_ANSWER_TIMEOUT_MS : FIRST_WORKER_ANSWER_TIMEOUT_MS;

        const workerSilent = Effect.suspend(() => {
          const failure = new QrDecoderError({
            operation: "decodeFrame",
            decoder: "worker",
            reason: "WorkerSilent",
            message:
              "The QR decoder worker stopped responding. Scanning falls back to the main thread.",
          });

          failDecoder(failure);

          return Effect.fail(failure);
        });

        return Effect.try({
          try: () => post(id),
          catch: (cause) =>
            new QrDecoderError({
              operation: "decodeFrame",
              decoder: "worker",
              reason: "WorkerRejectedFrame",
              message: "The camera frame could not be sent to the QR decoder worker.",
              cause,
            }),
        }).pipe(
          Effect.andThen(Deferred.await(response)),
          Effect.raceFirst(
            Effect.sleep(timeoutMs / 2).pipe(
              Effect.repeat({ times: 1 }),
              Effect.andThen(workerSilent),
            ),
          ),
          Effect.ensuring(Effect.sync(() => pendingScans.delete(id))),
        );
      });
    }

    return {
      detect: Effect.fnUntraced(function* (source) {
        if (decoderFailure) return yield* decoderFailure;

        if (!source.videoWidth || !source.videoHeight) return null;

        const now = performance.now();

        if (now - lastScanAt < WORKER_SCAN_INTERVAL_MS) return null;
        lastScanAt = now;

        if (useVideoFrame) {
          const outcome = yield* Effect.result(
            decodeOnWorker((id) => {
              const frame = new VideoFrame(source);

              try {
                worker.postMessage({ id, frame }, [frame]);
              } finally {
                frame.close();
              }
            }),
          );

          if (Result.isSuccess(outcome)) return outcome.success;
          const { reason } = outcome.failure;

          if (reason !== "WorkerRejectedFrame" && reason !== "WorkerUnreadableFrame") {
            return yield* outcome.failure;
          }

          reportUnexpectedError(outcome.failure);
          useVideoFrame = false;
        }

        const pixels = yield* scanCanvas.frame(source, "worker");

        if (!pixels) return null;

        const buffer = pixels.imageData.data.buffer;

        return yield* decodeOnWorker((id) => {
          worker.postMessage({ id, ...pixels.size, buffer }, [buffer]);
        }).pipe(
          Effect.tapError((failure) =>
            Effect.sync(() => {
              if (failure.reason === "WorkerRejectedFrame") failDecoder(failure);
            }),
          ),
        );
      }),
    };
  },
);

/** Expected failure when the browser has no camera capture API. */
class CameraUnsupported extends Data.TaggedError("CameraUnsupported")<{
  readonly operation: "startCamera";
  readonly reason: "MediaDevicesUnavailable";
}> {}

/** Expected failure when the camera stream cannot start or play; `exceptionName` is the browser's `DOMException` name, or empty for any other error. */
class CameraStartFailed extends Data.TaggedError("CameraStartFailed")<{
  readonly operation: "startCamera";
  readonly exceptionName: string;
  readonly cause: unknown;
}> {}

function cameraStartFailed(cause: unknown) {
  return new CameraStartFailed({
    operation: "startCamera",
    exceptionName: cause instanceof DOMException ? cause.name : "",
    cause,
  });
}

const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  video: {
    facingMode: { ideal: "environment" },
    width: { ideal: 1280 },
    height: { ideal: 720 },
  },
  audio: false,
};

type CameraVideo = { video: HTMLVideoElement; frameApi: VideoFrameCallbackApi | null };

function stopTracks(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

/** Stops the stream a camera request grants, now or later. A refused request has no stream to stop, and `startCamera` reports its failure. */
function stopTracksOnceGranted(request: Promise<MediaStream>) {
  void request.then(stopTracks, () => undefined);
}

/**
 * Requests the camera and plays it in `videoRef`'s element. The scope stops the stream, even when
 * the request resolves after the scope closed, and detaches it from the element when interrupted.
 *
 * @returns The playing video, `null` when the element is gone, or fails with `CameraStartFailed`.
 */
const startCamera = Effect.fnUntraced(function* (
  videoRef: RefObject<HTMLVideoElement | null>,
): Effect.fn.Return<CameraVideo | null, CameraStartFailed, Scope.Scope> {
  // eslint-disable-next-line effecttsgo/promise-in-effect-success -- the release needs the promise itself, to stop a camera granted after the scope closed.
  const request = yield* Effect.acquireRelease(
    // eslint-disable-next-line effecttsgo/lazy-promise-in-effect-sync -- as above: the pending request is the resource.
    Effect.sync(() => navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS)),
    (pending) => Effect.sync(() => stopTracksOnceGranted(pending)),
  );

  const stream = yield* Effect.tryPromise({ try: () => request, catch: cameraStartFailed });
  const video = videoRef.current;

  if (!video) return null;

  yield* Effect.acquireRelease(
    Effect.sync(() => {
      video.srcObject = stream;
    }),
    (_, exit) =>
      Effect.sync(() => {
        if (Exit.hasInterrupts(exit)) video.srcObject = null;
      }),
  );
  yield* Effect.tryPromise({ try: () => video.play(), catch: cameraStartFailed });

  return { video, frameApi: readVideoFrameCallbackApi(video) };
});

const whenDocumentVisible = Effect.suspend(() =>
  document.visibilityState === "visible"
    ? Effect.void
    : Effect.callback<void>((resume) => {
        function handleVisibilityChange() {
          if (document.visibilityState !== "visible") return;

          document.removeEventListener("visibilitychange", handleVisibilityChange);
          resume(Effect.void);
        }

        document.addEventListener("visibilitychange", handleVisibilityChange);

        return Effect.sync(() =>
          document.removeEventListener("visibilitychange", handleVisibilityChange),
        );
      }),
);

function nextVideoFrame({ frameApi }: CameraVideo): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    if (frameApi) {
      const handle = frameApi.requestVideoFrameCallback(() => resume(Effect.void));

      return Effect.sync(() => frameApi.cancelVideoFrameCallback(handle));
    }

    const handle = window.requestAnimationFrame(() => resume(Effect.void));

    return Effect.sync(() => window.cancelAnimationFrame(handle));
  });
}

/** Expected ways the camera scanner stops before it is unmounted. */
type CameraQrScannerFailure = CameraUnsupported | CameraStartFailed | QrDecodersUnavailable;

/**
 * Opens the decoders, starts the camera and decodes its frames until interrupted. Each frame takes
 * its handler from `scanHandler` before decoding starts, so a value decoded after the handler
 * changed still goes to the handler current when its frame was taken. The camera and decoders are
 * released when the program ends.
 *
 * @returns Fails with `CameraUnsupported` when the browser has no camera API, `QrDecodersUnavailable`
 * when no decoder can run or every decoder has failed, or `CameraStartFailed` when the camera cannot
 * start. Succeeds only when the video element is gone.
 */
function runCameraQrScanner({
  videoRef,
  scanHandler,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  scanHandler: () => (value: string) => void;
}): Effect.Effect<void, CameraQrScannerFailure> {
  let reportedCaptureFailure = false;

  function reportScanFailure(failure: QrDecoderError) {
    switch (failure.reason) {
      case "FrameCaptureFailed":
        if (reportedCaptureFailure) return;

        reportedCaptureFailure = true;
        reportUnexpectedError(failure);

        return;
      case "DecodeFailed":
      case "InitializationFailed":
      case "WorkerStartFailed":
      case "WorkerCrashed":
      case "WorkerRejectedFrame":
      case "WorkerUnreadableFrame":
      case "WorkerSilent":
      case "DetectorUnsupported":
        return;
      default:
        return casesHandled(failure.reason);
    }
  }

  function scanFrames(camera: CameraVideo, detector: QrDetector<HTMLVideoElement>) {
    const { video, frameApi } = camera;
    let lastVideoTime = -1;

    return Effect.forever(
      Effect.gen(function* () {
        yield* whenDocumentVisible;
        yield* nextVideoFrame(camera);

        if (document.visibilityState !== "visible") return;

        if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;

        if (!frameApi) {
          if (video.currentTime === lastVideoTime) return;

          lastVideoTime = video.currentTime;
        }

        const handleScan = scanHandler();
        const outcome = yield* Effect.result(detector.detect(video));

        if (Result.isFailure(outcome)) return reportScanFailure(outcome.failure);

        if (outcome.success) handleScan(outcome.success);
      }),
    );
  }

  return Effect.scoped(
    Effect.gen(function* () {
      if (!navigator.mediaDevices?.getUserMedia) {
        return yield* new CameraUnsupported({
          operation: "startCamera",
          reason: "MediaDevicesUnavailable",
        });
      }

      const cascade = yield* openQrDecoderCascade({
        worker: createWorkerQrDetector,
        mainThread: createMainThreadQrDetector,
        native: createNativeQrDetector,
        report: reportUnexpectedError,
      });

      const cameraStarted = yield* Deferred.make<CameraVideo>();

      const camera = startCamera(videoRef).pipe(
        Effect.flatMap((started) => {
          if (!started) return Effect.void;

          return Deferred.succeed(cameraStarted, started).pipe(Effect.andThen(Effect.never));
        }),
      );

      const scanning = cascade.run((detector) =>
        Deferred.await(cameraStarted).pipe(
          Effect.flatMap((started) => scanFrames(started, detector)),
        ),
      );

      yield* Effect.raceFirst(camera, scanning);
    }),
  );
}

function cameraFailureMessage(name: string): string {
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera access was denied. Use manual lookup instead.";

    case "NotFoundError":
    case "OverconstrainedError":
      return "No usable camera was found. Use manual lookup instead.";

    case "NotReadableError":
      return "The camera is in use elsewhere or not responding. Use manual lookup instead.";

    default:
      return "The camera could not be started. Use manual lookup instead.";
  }
}

type ScannerStatus =
  | { kind: "working" }
  | { kind: "unsupported" }
  | { kind: "failed"; message: string };

function statusForFailure(failure: CameraQrScannerFailure): ScannerStatus {
  return Match.valueTags(failure, {
    CameraUnsupported: (): ScannerStatus => ({ kind: "unsupported" }),
    CameraStartFailed: ({ exceptionName }): ScannerStatus => ({
      kind: "failed",
      message: cameraFailureMessage(exceptionName),
    }),
    QrDecodersUnavailable: ({ reason }): ScannerStatus => {
      switch (reason) {
        case "NoneSupported":
          return { kind: "unsupported" };
        case "AllFailed":
          return {
            kind: "failed",
            message: "QR code decoding couldn't start. Use manual lookup instead.",
          };
        default:
          return casesHandled(reason);
      }
    },
  });
}

/**
 * Acts on a decoded QR value. Resolve to `false` if that failed, so the same Ticket's next Rolling
 * QR code is tried without the Ticket leaving the camera's view first.
 */
export type ScanHandler = (value: string) => Promise<boolean> | void;

type SeenCode = { value: string; lastSeenAt: number; failed: boolean };

/** A scan handler with the codes it has seen, kept together so a late frame can't mark a code as seen for the next handler. */
type ScanTarget = { onScan: ScanHandler; seenCodes: Map<string, SeenCode> };

/** Identifies a code across Rolling QR code changes: the Ticket ID, or the whole value of any other code. */
function scannedCodeKey(value: string) {
  return Result.match(parseRollingTicketPayload(value), {
    onSuccess: ({ ticketId }) => ticketId,
    onFailure: () => value,
  });
}

/**
 * Attaches a camera stream (preferring the rear camera) to `videoRef` and reports support and
 * errors. `onScan` receives each Ticket once while it stays in view, and again once it has been out
 * of view for 2500 ms. If that scan failed, the Ticket's next Rolling QR code is also passed on.
 * A new `onScan` starts afresh, so keep its identity stable between renders.
 */
export function useCameraQrScanner({ onScan }: { onScan: ScanHandler }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<ScannerStatus>({ kind: "working" });
  const scanTargetRef = useRef<ScanTarget>({ onScan, seenCodes: new Map() });

  useEffect(() => {
    scanTargetRef.current = { onScan, seenCodes: new Map() };
  }, [onScan]);

  useEffect(() => {
    async function emitOncePerView(value: string, target: ScanTarget) {
      const now = Date.now();
      const key = scannedCodeKey(value);
      const seen = target.seenCodes.get(key);

      if (
        seen &&
        now - seen.lastSeenAt <= DUPLICATE_SCAN_COOLDOWN_MS &&
        (seen.value === value || !seen.failed)
      ) {
        seen.lastSeenAt = now;

        return;
      }

      const code: SeenCode = { value, lastSeenAt: now, failed: false };
      target.seenCodes.set(key, code);
      code.failed = (await target.onScan(value)) === false;
    }

    const video = videoRef.current;
    const unmounted = new AbortController();

    const scanner = runCameraQrScanner({
      videoRef,
      scanHandler: () => {
        const target = scanTargetRef.current;

        return (value) => void emitOncePerView(value, target);
      },
    });

    void runClientEffect(
      Effect.raceFirst(untilAborted(unmounted.signal), scanner).pipe(
        Effect.catch((cause) => Effect.sync(() => setStatus(statusForFailure(cause)))),
      ),
    );

    return () => {
      unmounted.abort();

      if (video) video.srcObject = null;
    };
  }, []);

  return {
    supported: status.kind !== "unsupported",
    error: status.kind === "failed" ? status.message : null,
    videoRef,
  };
}
