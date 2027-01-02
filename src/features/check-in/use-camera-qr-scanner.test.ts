import { act, useLayoutEffect } from "react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { useCameraQrScanner } from "@/features/check-in/use-camera-qr-scanner";
import { MAX_CONSECUTIVE_DECODE_FAILURES } from "@/features/check-in/qr-zxing-shared";
import { renderHook } from "@/lib/render-hook-test-helper";

afterEach(() => {
  vi.unstubAllGlobals();
});

const DENIED = "Camera access was denied. Use manual lookup instead.";
const NO_CAMERA = "No usable camera was found. Use manual lookup instead.";
const FAILED = "The camera could not be started. Use manual lookup instead.";

type StubStream = { getTracks: () => { stop: () => void }[] };

/** Stubs a browser whose only QR decoder is its own `BarcodeDetector`, with configurable camera and frame callbacks. */
function stubCamera({
  detect = () => Promise.resolve([]),
  getUserMedia,
}: {
  detect?: () => Promise<{ rawValue?: string }[]>;
  getUserMedia?: () => Promise<StubStream>;
} = {}) {
  const stopTrack = vi.fn<() => void>();
  const frameCallbacks: (() => void)[] = [];

  const requestFrame = vi.fn<(callback: () => void) => number>((callback) => {
    frameCallbacks.push(callback);

    return 7;
  });

  const cancelFrame = vi.fn<(handle: number) => void>();

  const video = {
    srcObject: null,
    readyState: 2,
    play: () => Promise.resolve(),
    requestVideoFrameCallback: requestFrame,
    cancelVideoFrameCallback: cancelFrame,
  };

  vi.stubGlobal("HTMLMediaElement", { HAVE_CURRENT_DATA: 2 });
  vi.stubGlobal("window", {
    BarcodeDetector: class {
      detect = detect;
    },
  });
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal("WebAssembly", undefined);
  vi.stubGlobal("document", { visibilityState: "visible" });
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia:
        getUserMedia ?? (() => Promise.resolve({ getTracks: () => [{ stop: stopTrack }] })),
    },
  });

  return {
    video,
    stopTrack,
    requestFrame,
    cancelFrame,
    emitFrame: () => {
      frameCallbacks.shift()?.();
    },
  };
}

test("unmounting the check-in scanner stops the camera and the scan for frames", async () => {
  const { video, stopTrack, requestFrame, cancelFrame } = stubCamera();

  const scanner = renderHook(() => {
    const { videoRef } = useCameraQrScanner({ onScan: () => {} });

    useLayoutEffect(() => {
      // @ts-expect-error -- The scanner uses only the stubbed parts of the video element.
      videoRef.current = video;
    }, [videoRef]);
  });

  await act(async () => {
    await vi.waitFor(() => expect(requestFrame).toHaveBeenCalledOnce());
  });
  expect(stopTrack).not.toHaveBeenCalled();

  scanner.unmount();

  await vi.waitFor(() => expect(stopTrack).toHaveBeenCalledOnce());
  expect(cancelFrame).toHaveBeenCalledWith(7);
});

test("reports scanning as unsupported when the browser has no camera API", async () => {
  const constructDetector = vi.fn<() => void>();

  vi.stubGlobal("window", {
    BarcodeDetector: class {
      detect = () => Promise.resolve([]);

      constructor() {
        constructDetector();
      }
    },
  });
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal("WebAssembly", undefined);
  vi.stubGlobal("navigator", {});

  const scanner = renderHook(() => useCameraQrScanner({ onScan: () => {} }));

  await vi.waitFor(async () => {
    await act(async () => {});
    expect(scanner.current().supported).toBe(false);
  });

  expect(scanner.current().error).toBeNull();
  expect(constructDetector).not.toHaveBeenCalled();
  scanner.unmount();
});

test("reports scanning as unsupported when no QR decoder can run", async () => {
  const getUserMedia = vi.fn<() => Promise<StubStream>>();

  vi.stubGlobal("window", {});
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal("WebAssembly", undefined);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });

  const scanner = renderHook(() => useCameraQrScanner({ onScan: () => {} }));

  await vi.waitFor(async () => {
    await act(async () => {});
    expect(scanner.current().supported).toBe(false);
  });

  expect(scanner.current().error).toBeNull();
  expect(getUserMedia).not.toHaveBeenCalled();
  scanner.unmount();
});

test.each([
  ["NotAllowedError", DENIED],
  ["SecurityError", DENIED],
  ["NotFoundError", NO_CAMERA],
  ["OverconstrainedError", NO_CAMERA],
  [
    "NotReadableError",
    "The camera is in use elsewhere or not responding. Use manual lookup instead.",
  ],
  ["AbortError", FAILED],
  ["", FAILED],
])("maps a %j camera failure to its message", async (name, message) => {
  const failure = name ? new DOMException("failed", name) : new Error("failed");

  stubCamera({ getUserMedia: () => Promise.reject(failure) });

  const scanner = renderHook(() => useCameraQrScanner({ onScan: () => {} }));

  await vi.waitFor(async () => {
    await act(async () => {});
    expect(scanner.current().error).toBe(message);
  });

  expect(scanner.current().supported).toBe(true);
  scanner.unmount();
});

test("reports a decoder failure when every decoder stops working", async () => {
  const { video, requestFrame, emitFrame } = stubCamera({
    detect: () => Promise.reject(new Error("decoder failed")),
  });

  const scanner = renderHook(() => {
    const result = useCameraQrScanner({ onScan: () => {} });

    useLayoutEffect(() => {
      // @ts-expect-error -- The scanner uses only the stubbed parts of the video element.
      result.videoRef.current = video;
    }, [result.videoRef]);

    return result;
  });

  for (let frame = 1; frame <= MAX_CONSECUTIVE_DECODE_FAILURES; frame += 1) {
    await act(async () => {
      await vi.waitFor(() => expect(requestFrame).toHaveBeenCalledTimes(frame));
      emitFrame();
    });
  }

  await vi.waitFor(async () => {
    await act(async () => {});
    expect(scanner.current().error).toBe(
      "QR code decoding couldn't start. Use manual lookup instead.",
    );
  });

  expect(scanner.current().supported).toBe(true);
  scanner.unmount();
});
