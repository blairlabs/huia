import { act, useLayoutEffect, useState } from "react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { useCameraQrScanner } from "@/features/check-in/use-camera-qr-scanner";
import type { QrDecodeRequest, QrWorkerResponse } from "@/features/check-in/qr-decoder-protocol";
import { MAX_CONSECUTIVE_DECODE_FAILURES } from "@/features/check-in/qr-zxing-shared";
import { renderHook } from "@/lib/render-hook-test-helper";
import type { ScanHandler } from "@/features/check-in/use-camera-qr-scanner";
import { rollingTicketPayload } from "@/shared/rolling-ticket-payload";

afterEach(() => {
  vi.useRealTimers();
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

function openScanner(video: ReturnType<typeof stubCamera>["video"], onScan: ScanHandler) {
  return renderHook(() => {
    const [handler, setHandler] = useState(() => onScan);
    const { videoRef } = useCameraQrScanner({ onScan: handler });

    useLayoutEffect(() => {
      // @ts-expect-error -- The scanner uses only the stubbed parts of the video element.
      videoRef.current = video;
    }, [videoRef]);

    return { changeHandler: (next: ScanHandler) => setHandler(() => next) };
  });
}

test("unmounting the check-in scanner stops the camera and the scan for frames", async () => {
  const { video, stopTrack, requestFrame, cancelFrame } = stubCamera();
  const scanner = openScanner(video, () => {});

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

/** Opens the scanner on a camera whose view the test controls, with a clock that moves only between frames. */
function watchView(onScan: ScanHandler) {
  let inView: string | null = null;

  const { video, requestFrame, emitFrame } = stubCamera({
    detect: () => Promise.resolve(inView === null ? [] : [{ rawValue: inView }]),
  });

  const clock = vi.spyOn(Date, "now").mockReturnValue(0);
  let now = 0;
  let frames = 0;

  const scanner = openScanner(video, onScan);

  const nextFrameRequested = () =>
    vi.waitFor(() => expect(requestFrame).toHaveBeenCalledTimes(frames + 1), { interval: 1 });

  return {
    /** Keeps `value` (or nothing) in view for `seconds`, scanning a frame every 100 ms. */
    show: async (value: string | null, seconds: number) => {
      inView = value;

      for (let frame = 0; frame < seconds * 10; frame += 1) {
        await nextFrameRequested();
        now += 100;
        clock.mockReturnValue(now);
        emitFrame();
        frames += 1;
      }

      await nextFrameRequested();
    },
    changeHandler: (next: ScanHandler) => act(() => scanner.current().changeHandler(next)),
    close: () => {
      scanner.unmount();
      clock.mockRestore();
    },
  };
}

const ANA = rollingTicketPayload("ana", "11111111");
const ANA_ROLLED = rollingTicketPayload("ana", "22222222");
const BEN = rollingTicketPayload("ben", "33333333");

test("a ticket held in view is scanned once, even when its code rolls", async () => {
  const onScan = vi.fn<ScanHandler>();
  const view = watchView(onScan);

  await view.show(ANA, 6);
  await view.show(ANA_ROLLED, 6);
  view.close();

  expect(onScan.mock.calls.map(([value]) => value)).toEqual([ANA]);
});

test("another ticket scans straight away, and one shown again later scans again", async () => {
  const onScan = vi.fn<ScanHandler>();
  const view = watchView(onScan);

  await view.show(ANA, 1);
  await view.show(BEN, 0.1);
  await view.show(ANA, 0.1);
  expect(onScan.mock.calls.map(([value]) => value)).toEqual([ANA, BEN]);

  await view.show(null, 3);
  await view.show(ANA, 0.1);
  view.close();

  expect(onScan.mock.calls.map(([value]) => value)).toEqual([ANA, BEN, ANA]);
});

test("a ticket still in view when the handler changes is scanned once by the new handler", async () => {
  const onScan = vi.fn<ScanHandler>();
  const onScanNextSession = vi.fn<ScanHandler>();
  const view = watchView(onScan);

  await view.show(ANA, 1);
  view.changeHandler(onScanNextSession);
  await view.show(ANA, 6);
  view.close();

  expect(onScan).toHaveBeenCalledExactlyOnceWith(ANA);
  expect(onScanNextSession).toHaveBeenCalledExactlyOnceWith(ANA);
});

test("after a failed scan, the same code waits but the ticket's next code is tried", async () => {
  const onScan = vi.fn<ScanHandler>((value) => Promise.resolve(value !== ANA));

  const view = watchView(onScan);

  await view.show(ANA, 6);
  expect(onScan.mock.calls.map(([value]) => value)).toEqual([ANA]);

  await view.show(ANA_ROLLED, 6);
  view.close();

  expect(onScan.mock.calls.map(([value]) => value)).toEqual([ANA, ANA_ROLLED]);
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

function stubWorkerCamera(reply: (request: QrDecodeRequest) => QrWorkerResponse | undefined) {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setImmediate", "clearImmediate", "performance", "Date"],
  });
  const camera = stubCamera();
  const video = { ...camera.video, readyState: 2, videoWidth: 1280, videoHeight: 720 };
  const onScan = vi.fn<(value: string) => void>();
  const closeFrame = vi.fn<() => void>();
  const terminate = vi.fn<() => void>();
  let deliver: ((message: QrWorkerResponse) => void) | undefined;

  camera.requestFrame.mockImplementation((callback) => Number(setTimeout(callback, 32)));
  camera.cancelFrame.mockImplementation((handle) => clearTimeout(handle));

  vi.stubGlobal("WebAssembly", {});
  vi.stubGlobal("HTMLMediaElement", { HAVE_CURRENT_DATA: 2 });
  vi.stubGlobal(
    "VideoFrame",
    class {
      close = closeFrame;
    },
  );
  vi.stubGlobal("document", {
    visibilityState: "visible",
    createElement: vi
      .fn<() => { getContext: () => object | null }>(() => ({ getContext: () => null }))
      .mockReturnValueOnce({
        getContext: () => ({
          drawImage: () => {},
          getImageData: () => ({ data: new Uint8ClampedArray(4) }),
        }),
      }),
  });
  vi.stubGlobal("window", {
    BarcodeDetector: class {
      detect = () => Promise.resolve([{ rawValue: "next decoder" }]);
    },
  });
  vi.stubGlobal(
    "Worker",
    class {
      terminate = terminate;
      postMessage = (request: QrDecodeRequest) => {
        const response = reply(request);

        if (response) queueMicrotask(() => deliver?.(response));
      };
      addEventListener = (
        type: string,
        listener: (event: MessageEvent<QrWorkerResponse>) => void,
      ) => {
        if (type === "message") deliver = (data) => listener(new MessageEvent("message", { data }));
      };
    },
  );

  return {
    ...camera,
    video,
    onScan,
    closeFrame,
    terminate,
    deliver: (data: QrWorkerResponse) => deliver?.(data),
  };
}

function advanceScanner(ms: number) {
  return act(async () => await vi.advanceTimersByTimeAsync(ms));
}

function rejectFrameConstruction(): never {
  throw new DOMException("No frame", "InvalidStateError");
}

test.for(["missing API", "constructor throws", "transfer throws", "worker cannot read"] as const)(
  "%s switches scanning to pixels for the rest of the session",
  async (failure) => {
    const requests: string[] = [];

    const camera = stubWorkerCamera((request) => {
      if ("frame" in request) {
        requests.push("frame");

        if (failure === "transfer throws")
          throw new DOMException("Cannot transfer", "DataCloneError");

        return {
          type: "decode-failed",
          id: request.id,
          reason: "WorkerUnreadableFrame",
          error: { name: "UnreadableFrame", message: "Draw failed" },
        };
      }

      requests.push("pixels");

      return { type: "decode-result", id: request.id, value: `ticket ${request.id}` };
    });

    const construct = vi.fn<() => never>(rejectFrameConstruction);

    if (failure === "missing API") vi.stubGlobal("VideoFrame", undefined);

    if (failure === "constructor throws") vi.stubGlobal("VideoFrame", construct);

    const scanner = openScanner(camera.video, camera.onScan);
    await advanceScanner(64);
    expect(camera.onScan).toHaveBeenCalledOnce();
    await advanceScanner(136);
    scanner.unmount();

    const transferred = failure === "transfer throws" || failure === "worker cannot read";
    expect(requests).toEqual(transferred ? ["frame", "pixels", "pixels"] : ["pixels", "pixels"]);
    expect(camera.closeFrame).toHaveBeenCalledTimes(transferred ? 1 : 0);
    expect(construct).toHaveBeenCalledTimes(failure === "constructor throws" ? 1 : 0);
    expect(camera.onScan).toHaveBeenCalledTimes(2);
  },
);

test.for([
  { answers: 0, timeout: 15_000 },
  { answers: 1, timeout: 2000 },
])(
  "a silent worker with $answers previous answers falls back after $timeout ms",
  async ({ answers, timeout }) => {
    const camera = stubWorkerCamera(({ id }) =>
      id < answers ? { type: "decode-result", id, value: null } : undefined,
    );

    const scanner = openScanner(camera.video, camera.onScan);

    await advanceScanner(200);
    expect(camera.closeFrame).toHaveBeenCalledTimes(answers + 1);

    await advanceScanner(timeout - 201);
    expect(camera.terminate).not.toHaveBeenCalled();
    expect(camera.onScan).not.toHaveBeenCalled();

    await advanceScanner(256);
    expect(camera.terminate).toHaveBeenCalledOnce();
    expect(camera.onScan).toHaveBeenCalledExactlyOnceWith("next decoder");
    scanner.unmount();
  },
);

test("a worker can answer after the clock jumps past its timeout during the first wait", async () => {
  const camera = stubWorkerCamera(({ id }) =>
    id === 0 ? { type: "decode-result", id, value: null } : undefined,
  );

  const scanner = openScanner(camera.video, camera.onScan);

  await advanceScanner(200);
  expect(camera.closeFrame).toHaveBeenCalledTimes(2);

  await act(async () => {
    vi.setSystemTime(Date.now() + 3000);
    await vi.advanceTimersToNextTimerAsync();
  });

  camera.deliver({ type: "decode-result", id: 1, value: "ticket after wake" });
  await advanceScanner(1);
  expect(camera.onScan).toHaveBeenCalledExactlyOnceWith("ticket after wake");
  expect(camera.terminate).not.toHaveBeenCalled();
  scanner.unmount();
});

test("stopping a scan with a frame in flight closes it and ignores the late answer", async () => {
  const camera = stubWorkerCamera(() => undefined);
  const scanner = openScanner(camera.video, camera.onScan);

  await advanceScanner(64);
  expect(camera.closeFrame).toHaveBeenCalledOnce();
  scanner.unmount();
  await advanceScanner(1);

  camera.deliver({ type: "decode-result", id: 0, value: "late ticket" });
  await advanceScanner(1);
  expect(camera.onScan).not.toHaveBeenCalled();
  expect(camera.terminate).toHaveBeenCalledOnce();
  expect(camera.stopTrack).toHaveBeenCalledOnce();
});
