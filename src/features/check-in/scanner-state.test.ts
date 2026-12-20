import { describe, expect, it } from "vite-plus/test";
import {
  cameraFailureForName,
  scannerReducer,
  initialScannerState,
} from "@/features/check-in/scanner-state";
import type { ScannerFailure } from "@/features/check-in/scanner-state";

describe("cameraFailureForName", () => {
  it("maps a denied permission", () => {
    expect(cameraFailureForName("NotAllowedError")).toEqual({
      kind: "denied",
      message: "Camera access was denied. Allow camera access for this site, then reload the page.",
    });
  });

  it("maps a blocked camera", () => {
    expect(cameraFailureForName("SecurityError")).toEqual({
      kind: "denied",
      message: "Camera access was denied. Allow camera access for this site, then reload the page.",
    });
  });

  it("maps a missing camera", () => {
    expect(cameraFailureForName("NotFoundError")).toEqual({
      kind: "no-camera",
      message: "No usable camera was found. Use the manual lookup below.",
    });
  });

  it("maps an unsatisfiable camera request", () => {
    expect(cameraFailureForName("OverconstrainedError")).toEqual({
      kind: "no-camera",
      message: "No usable camera was found. Use the manual lookup below.",
    });
  });

  it("maps a camera held by another app", () => {
    expect(cameraFailureForName("NotReadableError")).toEqual({
      kind: "in-use",
      message: "The camera is already in use. Close the other app using it, then reload the page.",
    });
  });

  it("falls back for other failures", () => {
    expect(cameraFailureForName("AbortError")).toEqual({
      kind: "failed",
      message: "The camera could not be started. Reload the page to try again.",
    });
    expect(cameraFailureForName("")).toEqual({
      kind: "failed",
      message: "The camera could not be started. Reload the page to try again.",
    });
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
      message: "The camera is already in use. Close the other app using it, then reload the page.",
    };

    const failed = scannerReducer(scanning, { type: "camera-failed", failure });

    expect(failed).toEqual(failure);
    expect(scannerReducer(failed, { type: "stream-started" })).toEqual(failure);
  });

  it("reports a decoder failure while scanning", () => {
    const scanning = scannerReducer(initialScannerState(), { type: "stream-started" });

    expect(scannerReducer(scanning, { type: "decoder-failed" })).toEqual({
      kind: "decoder",
      message: "QR code decoding couldn't start. Use the manual lookup below.",
    });
  });

  it("ignores a camera error after the scanner is unsupported", () => {
    const state = scannerReducer(initialScannerState(), { type: "camera-unsupported" });

    expect(
      scannerReducer(state, {
        type: "camera-failed",
        failure: {
          kind: "denied",
          message:
            "Camera access was denied. Allow camera access for this site, then reload the page.",
        },
      }),
    ).toEqual({ kind: "unsupported" });
  });
});
