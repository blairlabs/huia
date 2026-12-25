import { describe, expect, it } from "vite-plus/test";
import {
  cameraFailureForName,
  scannerReducer,
  initialScannerState,
} from "@/features/check-in/scanner-state";
import type { ScannerFailure } from "@/features/check-in/scanner-state";

const DENIED = "Camera access was denied. Use manual lookup instead.";
const NO_CAMERA = "No usable camera was found. Use manual lookup instead.";
const FAILED = "The camera could not be started. Use manual lookup instead.";

describe("cameraFailureForName", () => {
  it.each([
    ["NotAllowedError", "denied", DENIED],
    ["SecurityError", "denied", DENIED],
    ["NotFoundError", "no-camera", NO_CAMERA],
    ["OverconstrainedError", "no-camera", NO_CAMERA],
    [
      "NotReadableError",
      "in-use",
      "The camera is in use elsewhere or not responding. Use manual lookup instead.",
    ],
    ["AbortError", "failed", FAILED],
    ["", "failed", FAILED],
  ])("maps %j to a %s failure", (name, kind, message) => {
    expect(cameraFailureForName(name)).toEqual({ kind, message });
  });
});

describe("scannerReducer", () => {
  it("moves from starting to scanning once the stream plays", () => {
    expect(scannerReducer(initialScannerState(), { type: "stream-started" })).toEqual({
      kind: "scanning",
    });
  });

  it("reports a started camera as supported", () => {
    const state = scannerReducer(initialScannerState(), { type: "stream-started" });

    expect(scannerReducer(state, { type: "camera-unsupported" })).toEqual({ kind: "unsupported" });
  });

  it("keeps a failure out of the scanning state", () => {
    const scanning = scannerReducer(initialScannerState(), { type: "stream-started" });

    const failure: ScannerFailure = {
      kind: "in-use",
      message: "The camera is in use elsewhere or not responding. Use manual lookup instead.",
    };

    const failed = scannerReducer(scanning, { type: "camera-failed", failure });

    expect(failed).toEqual(failure);
    expect(scannerReducer(failed, { type: "stream-started" })).toEqual(failure);
  });

  it("reports a decoder failure while scanning", () => {
    const scanning = scannerReducer(initialScannerState(), { type: "stream-started" });

    expect(scannerReducer(scanning, { type: "decoder-failed" })).toEqual({
      kind: "decoder",
      message: "QR code decoding couldn't start. Use manual lookup instead.",
    });
  });

  it("ignores a camera error after the scanner is unsupported", () => {
    const state = scannerReducer(initialScannerState(), { type: "camera-unsupported" });

    expect(
      scannerReducer(state, {
        type: "camera-failed",
        failure: {
          kind: "denied",
          message: "Camera access was denied. Use manual lookup instead.",
        },
      }),
    ).toEqual({ kind: "unsupported" });
  });
});
