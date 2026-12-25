import { act, useLayoutEffect } from "react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { useCameraQrScanner } from "@/features/check-in/use-camera-qr-scanner";
import { renderHook } from "@/lib/render-hook-test-helper";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Stubs a browser whose only QR decoder is its own `BarcodeDetector` and whose camera is granted at once, and a video element that never delivers a frame. */
function stubCamera() {
  const stopTrack = vi.fn<() => void>();
  const requestFrame = vi.fn<(callback: () => void) => number>(() => 7);
  const cancelFrame = vi.fn<(handle: number) => void>();

  const video = {
    srcObject: null,
    play: () => Promise.resolve(),
    requestVideoFrameCallback: requestFrame,
    cancelVideoFrameCallback: cancelFrame,
  };

  vi.stubGlobal("window", {
    BarcodeDetector: class {
      detect = () => Promise.resolve([]);
    },
  });
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal("WebAssembly", undefined);
  vi.stubGlobal("document", { visibilityState: "visible" });
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: stopTrack }] }),
    },
  });

  return { video, stopTrack, requestFrame, cancelFrame };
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
