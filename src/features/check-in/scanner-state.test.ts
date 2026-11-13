import { describe, expect, it } from "vitest";
import {
  cameraFailureForName,
  scannerReducer,
  startingScannerState,
  type ScannerFailure,
} from "./scanner-state";

describe("cameraFailureForName", () => {
  it("maps a denied permission", () => {
    expect(cameraFailureForName("NotAllowedError")).toEqual({
      status: "denied",
      message: "Camera access was denied.",
    });
  });

  it("maps a blocked camera", () => {
    expect(cameraFailureForName("SecurityError")).toEqual({
      status: "denied",
      message: "Camera access was denied.",
    });
  });

  it("maps a missing camera", () => {
    expect(cameraFailureForName("NotFoundError")).toEqual({
      status: "no-camera",
      message: "No usable camera was found.",
    });
  });

  it("maps an unsatisfiable camera request", () => {
    expect(cameraFailureForName("OverconstrainedError")).toEqual({
      status: "no-camera",
      message: "No usable camera was found.",
    });
  });

  it("maps a camera held by another app", () => {
    expect(cameraFailureForName("NotReadableError")).toEqual({
      status: "in-use",
      message: "The camera is already in use.",
    });
  });

  it("falls back for other failures", () => {
    expect(cameraFailureForName("AbortError")).toEqual({
      status: "failed",
      message: "The camera could not be started.",
    });
    expect(cameraFailureForName("")).toEqual({
      status: "failed",
      message: "The camera could not be started.",
    });
  });
});

describe("scannerReducer", () => {
  it("moves from starting to scanning once the stream plays", () => {
    expect(scannerReducer(startingScannerState(), { type: "stream-started" })).toEqual({
      status: "scanning",
    });
  });

  it("reports a started camera as supported", () => {
    const state = scannerReducer(startingScannerState(), { type: "stream-started" });

    expect(scannerReducer(state, { type: "unsupported" })).toEqual({ status: "unsupported" });
  });

  it("keeps a failure out of the scanning state", () => {
    const scanning = scannerReducer(startingScannerState(), { type: "stream-started" });

    const failure: ScannerFailure = {
      status: "in-use",
      message: "The camera is already in use.",
    };

    const failed = scannerReducer(scanning, { type: "camera-error", failure });

    expect(failed).toEqual(failure);
    expect(scannerReducer(failed, { type: "stream-started" })).toEqual(failure);
  });

  it("ignores a camera error after the scanner is unsupported", () => {
    const state = scannerReducer(startingScannerState(), { type: "unsupported" });

    expect(
      scannerReducer(state, {
        type: "camera-error",
        failure: { status: "denied", message: "Camera access was denied." },
      }),
    ).toEqual({ status: "unsupported" });
  });
});
