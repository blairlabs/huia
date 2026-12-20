import { useEffect, useReducer, useRef } from "react";
import { Result } from "effect";
import type * as ZxingReader from "zxing-wasm/reader";
import {
  cameraFailureForName,
  scannerError,
  scannerReducer,
  scannerSupported,
  initialScannerState,
} from "@/features/check-in/scanner-state";
import { QrDecoderError, applyWorkerResponse } from "@/features/check-in/qr-decoder-protocol";
import type {
  PendingQrScan,
  QrDecoderName,
  QrDetectOutcome,
  QrWorkerResponse,
} from "@/features/check-in/qr-decoder-protocol";
import { createCascadeQrDetector } from "@/features/check-in/qr-decoder-cascade";
import type { DecoderFailureHandler, QrDetector } from "@/features/check-in/qr-decoder-cascade";
import {
  ZXING_READER_OPTIONS,
  createDecodeFailureTracker,
  locateZxingReaderWasm,
} from "@/features/check-in/qr-zxing-shared";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { casesHandled } from "@/shared/defects";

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

type UseCameraQrScannerOptions = {
  onScan: (value: string) => void;
  duplicateCooldownMs?: number;
};

const MAX_SCAN_SIZE = 1280;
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

function getScanSize(source: HTMLVideoElement, maxSize: number): ScanSize | null {
  const sourceWidth = source.videoWidth;
  const sourceHeight = source.videoHeight;

  if (!sourceWidth || !sourceHeight) return null;

  const scale = Math.min(1, maxSize / Math.max(sourceWidth, sourceHeight));

  return {
    width: Math.max(1, Math.round(sourceWidth * scale)),
    height: Math.max(1, Math.round(sourceHeight * scale)),
  };
}

type ScanFrame = { imageData: ImageData; size: ScanSize };

function createScanCanvas() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) return null;

  return {
    canvas,
    context,
    frame(
      source: HTMLVideoElement,
      maxSize: number,
      decoder: QrDecoderName,
    ): Result.Result<ScanFrame | null, QrDecoderError> {
      const size = getScanSize(source, maxSize);

      if (!size) return Result.succeed(null);

      try {
        if (canvas.width !== size.width) canvas.width = size.width;

        if (canvas.height !== size.height) canvas.height = size.height;

        context.drawImage(source, 0, 0, size.width, size.height);

        return Result.succeed({
          imageData: context.getImageData(0, 0, size.width, size.height),
          size,
        });
      } catch (cause) {
        if (!(cause instanceof DOMException)) throw cause;

        return Result.fail(
          new QrDecoderError({
            operation: "captureFrame",
            decoder,
            reason: "FrameCaptureFailed",
            message:
              "The camera frame could not be read. Scanning continues with the next frame; inspect the cause for the browser's error.",
            cause,
          }),
        );
      }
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

function constructBarcodeDetector(
  Detector: BarcodeDetectorConstructor,
): Result.Result<BarcodeDetectorInstance, QrDecoderError> {
  try {
    return Result.succeed(new Detector({ formats: ["qr_code"] }));
  } catch (cause) {
    if (!(cause instanceof TypeError) && !(cause instanceof DOMException)) throw cause;

    return Result.fail(
      new QrDecoderError({
        operation: "createDetector",
        decoder: "native",
        reason: "DetectorUnsupported",
        message:
          "This browser's barcode detector does not support QR codes. Check the browser named in this report.",
        cause,
      }),
    );
  }
}

function createNativeQrDetector(
  onFailure: DecoderFailureHandler,
): QrDetector<HTMLVideoElement> | null {
  const Detector = window.BarcodeDetector;

  if (!Detector) return null;

  const constructed = constructBarcodeDetector(Detector);

  if (Result.isFailure(constructed)) {
    reportUnexpectedError(constructed.failure);

    return null;
  }

  const detector = constructed.success;
  let lastFailure = decodeFailure("native", undefined);
  const failureTracker = createDecodeFailureTracker(() => onFailure(lastFailure));

  return {
    async detect(source) {
      try {
        const [code] = await detector.detect(source);

        failureTracker.reportSuccess();

        return Result.succeed(code?.rawValue ?? null);
      } catch (cause) {
        lastFailure = decodeFailure("native", cause);
        failureTracker.reportFailure();

        return Result.fail(lastFailure);
      }
    },
    dispose() {},
  };
}

function createMainThreadQrDetector(
  onFailure: DecoderFailureHandler,
): QrDetector<HTMLVideoElement> | null {
  if (typeof WebAssembly === "undefined") return null;

  const scanCanvas = createScanCanvas();

  if (!scanCanvas) return null;

  let initializationFailure: QrDecoderError | null = null;
  let lastDecodeAt = 0;
  let lastFailure = decodeFailure("main-thread", undefined);
  const failureTracker = createDecodeFailureTracker(() => onFailure(lastFailure));

  const ready = (async (): Promise<Result.Result<typeof ZxingReader, QrDecoderError>> => {
    try {
      const reader = await import("zxing-wasm/reader");
      await reader.prepareZXingModule({
        overrides: { locateFile: locateZxingReaderWasm },
        fireImmediately: true,
      });

      return Result.succeed(reader);
    } catch (cause) {
      const failure = new QrDecoderError({
        operation: "initializeDecoder",
        decoder: "main-thread",
        reason: "InitializationFailed",
        message: "The QR decoder could not be loaded. Inspect the cause for the module load error.",
        cause,
      });

      initializationFailure = failure;
      onFailure(failure);

      return Result.fail(failure);
    }
  })();

  return {
    async detect(source) {
      if (initializationFailure) return Result.fail(initializationFailure);

      const now = performance.now();

      if (now - lastDecodeAt < MAIN_THREAD_SCAN_INTERVAL_MS) return Result.succeed(null);
      lastDecodeAt = now;

      const frame = scanCanvas.frame(source, MAX_SCAN_SIZE, "main-thread");

      if (Result.isFailure(frame)) return Result.fail(frame.failure);

      if (!frame.success) return Result.succeed(null);

      const loaded = await ready;

      if (Result.isFailure(loaded)) return Result.fail(loaded.failure);

      try {
        const [code] = await loaded.success.readBarcodes(
          frame.success.imageData,
          ZXING_READER_OPTIONS,
        );

        failureTracker.reportSuccess();

        return Result.succeed(code?.text ?? null);
      } catch (cause) {
        lastFailure = decodeFailure("main-thread", cause);
        failureTracker.reportFailure();

        return Result.fail(lastFailure);
      }
    },
    dispose() {},
  };
}

function startQrWorker(): Result.Result<Worker, QrDecoderError> {
  try {
    return Result.succeed(
      new Worker(new URL("./qr-decoder.worker.ts", import.meta.url), { type: "module" }),
    );
  } catch (cause) {
    if (!(cause instanceof DOMException) && !(cause instanceof TypeError)) throw cause;

    return Result.fail(
      new QrDecoderError({
        operation: "createDetector",
        decoder: "worker",
        reason: "WorkerStartFailed",
        message:
          "The QR decoder worker could not start, so scanning fell back to the main thread. Inspect the cause for the browser's error.",
        cause,
      }),
    );
  }
}

function stoppedFailure(decoder: QrDecoderName) {
  return new QrDecoderError({
    operation: "detect",
    decoder,
    reason: "Stopped",
    message: "The QR decoder was stopped before this frame finished decoding.",
  });
}

function createWorkerQrDetector(
  onFailure: DecoderFailureHandler,
): QrDetector<HTMLVideoElement> | null {
  if (typeof Worker === "undefined" || typeof WebAssembly === "undefined") return null;

  const scanCanvas = createScanCanvas();

  if (!scanCanvas) return null;

  const started = startQrWorker();

  if (Result.isFailure(started)) {
    reportUnexpectedError(started.failure);

    return null;
  }

  const worker = started.success;
  let nextScanId = 0;
  let decoderFailure: QrDecoderError | null = null;
  const pendingScans = new Map<number, PendingQrScan>();

  function settlePendingScans(failure: QrDecoderError) {
    const scans = [...pendingScans.values()];
    pendingScans.clear();

    for (const scan of scans) scan.resolve(Result.fail(failure));
  }

  function failDecoder(failure: QrDecoderError) {
    if (decoderFailure) return;

    decoderFailure = failure;
    settlePendingScans(failure);
    onFailure(failure);
  }

  worker.addEventListener("message", (event: MessageEvent<QrWorkerResponse>) => {
    const failure = applyWorkerResponse(pendingScans, event.data);

    if (failure) failDecoder(failure);
  });

  worker.addEventListener("error", (event) => {
    failDecoder(
      new QrDecoderError({
        operation: "decodeFrame",
        decoder: "worker",
        reason: "WorkerCrashed",
        message:
          "The QR decoder worker crashed, so scanning fell back to the main thread. Inspect the cause for the worker error.",
        cause: event,
      }),
    );
  });

  return {
    detect(source) {
      if (decoderFailure) return Promise.resolve(Result.fail(decoderFailure));

      const frame = scanCanvas.frame(source, MAX_SCAN_SIZE, "worker");

      if (Result.isFailure(frame)) return Promise.resolve(Result.fail(frame.failure));

      if (!frame.success) return Promise.resolve(Result.succeed(null));

      const { imageData, size } = frame.success;
      const buffer = imageData.data.buffer;
      const id = nextScanId;
      nextScanId += 1;

      return new Promise<QrDetectOutcome>((resolve) => {
        pendingScans.set(id, { resolve });

        try {
          worker.postMessage({ id, width: size.width, height: size.height, buffer }, [buffer]);
        } catch (cause) {
          if (!(cause instanceof DOMException)) throw cause;

          const failure = new QrDecoderError({
            operation: "decodeFrame",
            decoder: "worker",
            reason: "WorkerRejectedFrame",
            message:
              "The QR decoder worker rejected a frame. Scanning falls back to the main thread.",
            cause,
          });

          pendingScans.delete(id);
          resolve(Result.fail(failure));
          failDecoder(failure);
        }
      });
    },
    dispose() {
      worker.terminate();
      settlePendingScans(stoppedFailure("worker"));
    },
  };
}

/** Attach a camera stream (preferring the rear camera) to `videoRef` and report support and errors; `onScan` receives decoded QR values, suppressing repeats of the last emitted value within the cooldown (2500 ms by default). */
export function useCameraQrScanner({
  onScan,
  duplicateCooldownMs = 2500,
}: UseCameraQrScannerOptions) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, dispatch] = useReducer(scannerReducer, initialScannerState());
  const lastScanRef = useRef<{ value: string; at: number } | null>(null);
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (!navigator.mediaDevices?.getUserMedia) {
      dispatch({ type: "camera-unsupported" });

      return;
    }

    let stream: MediaStream | null = null;
    let videoElement: HTMLVideoElement | null = null;
    let videoFrameApi: VideoFrameCallbackApi | null = null;
    let frameRequest: number | null = null;
    let cancelled = false;
    let scanning = false;
    let lastVideoTime = -1;
    let reportedCaptureFailure = false;

    const detector = createCascadeQrDetector({
      worker: createWorkerQrDetector,
      mainThread: createMainThreadQrDetector,
      native: createNativeQrDetector,
      report: reportUnexpectedError,
      onFatalFailure() {
        if (cancelled) return;

        cancelled = true;
        cancelScheduledFrame();
        stopStream();
        dispatch({ type: "decoder-failed" });
      },
    });

    if (!detector) {
      dispatch({ type: "camera-unsupported" });

      return;
    }

    const activeDetector = detector;

    function stopStream() {
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    }

    function shouldEmitScan(value: string) {
      const now = Date.now();
      const lastScan = lastScanRef.current;

      if (lastScan && lastScan.value === value && now - lastScan.at <= duplicateCooldownMs) {
        return false;
      }

      lastScanRef.current = { value, at: now };

      return true;
    }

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
        case "DetectorUnsupported":
        case "DecoderCrashed":
        case "Stopped":
        case "Unavailable":
          return;
        default:
          return casesHandled(failure.reason);
      }
    }

    async function scanFrame() {
      const video = videoRef.current;

      if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || scanning) return;

      if (!videoFrameApi) {
        if (video.currentTime === lastVideoTime) return;

        lastVideoTime = video.currentTime;
      }

      scanning = true;
      const scanCallback = onScanRef.current;

      try {
        const outcome = await activeDetector.detect(video);

        if (Result.isFailure(outcome)) {
          reportScanFailure(outcome.failure);

          return;
        }

        const value = outcome.success;

        if (!cancelled && value && shouldEmitScan(value)) scanCallback(value);
      } finally {
        scanning = false;
      }
    }

    function cancelScheduledFrame() {
      if (frameRequest === null) return;

      if (videoFrameApi) videoFrameApi.cancelVideoFrameCallback(frameRequest);
      else window.cancelAnimationFrame(frameRequest);
      frameRequest = null;
    }

    function scheduleNextFrame() {
      if (cancelled || frameRequest !== null) return;

      if (!videoElement || document.visibilityState !== "visible") return;

      frameRequest = videoFrameApi
        ? videoFrameApi.requestVideoFrameCallback(runScanTick)
        : window.requestAnimationFrame(runScanTick);
    }

    function runScanTick() {
      frameRequest = null;
      void scanFrame();
      scheduleNextFrame();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") scheduleNextFrame();
      else cancelScheduledFrame();
    }

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stopStream();

          return;
        }

        const video = videoRef.current;

        if (!video) {
          stopStream();

          return;
        }

        videoElement = video;
        videoFrameApi = readVideoFrameCallbackApi(video);
        video.srcObject = stream;
        await video.play();

        if (cancelled) return;

        dispatch({ type: "stream-started" });
        scheduleNextFrame();
      } catch (cause) {
        stopStream();

        if (cancelled) return;

        const name = cause instanceof DOMException ? cause.name : "";
        dispatch({ type: "camera-failed", failure: cameraFailureForName(name) });
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    void start();

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      cancelScheduledFrame();
      detector.dispose();
      stopStream();

      if (videoElement) videoElement.srcObject = null;
    };
  }, [duplicateCooldownMs]);

  return { error: scannerError(state), supported: scannerSupported(state), videoRef };
}
