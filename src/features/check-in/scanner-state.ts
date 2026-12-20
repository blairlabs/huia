import { casesHandled } from "@/shared/defects";

/** Terminal camera or decoder failure state with a caller-facing message. */
export type ScannerFailure =
  | { kind: "denied"; message: string }
  | { kind: "no-camera"; message: string }
  | { kind: "in-use"; message: string }
  | { kind: "failed"; message: string }
  | { kind: "decoder"; message: string };

/** Lifecycle state of the camera QR scanner, from startup through scanning or a failure. */
export type ScannerState =
  | { kind: "unsupported" }
  | { kind: "starting" }
  | { kind: "scanning" }
  | ScannerFailure;

/** Events that transition the camera QR scanner state machine. */
export type ScannerEvent =
  | { type: "camera-unsupported" }
  | { type: "stream-started" }
  | { type: "camera-failed"; failure: ScannerFailure }
  | { type: "decoder-failed" };

/** Create the scanner state before camera startup or support has been determined. */
export function initialScannerState(): ScannerState {
  return { kind: "starting" };
}

/** Map a media `DOMException` name to a scanner failure state and message. */
export function cameraFailureForName(name: string): ScannerFailure {
  switch (name) {
    case "NotAllowedError":
      return {
        kind: "denied",
        message:
          "Camera access was denied. Allow camera access for this site, then reload the page.",
      };

    case "SecurityError":
      return { kind: "denied", message: "Camera access was denied. Use the manual lookup below." };

    case "NotFoundError":
    case "OverconstrainedError":
      return {
        kind: "no-camera",
        message: "No usable camera was found. Use the manual lookup below.",
      };

    case "NotReadableError":
      return {
        kind: "in-use",
        message: "The camera is in use elsewhere or not responding. Use the manual lookup below.",
      };

    default:
      return {
        kind: "failed",
        message: "The camera could not be started. Use the manual lookup below.",
      };
  }
}

/** Reduce a scanner event, applying stream and failure transitions only while starting or scanning. */
export function scannerReducer(state: ScannerState, event: ScannerEvent): ScannerState {
  switch (event.type) {
    case "camera-unsupported":
      return { kind: "unsupported" };

    case "stream-started":
      return state.kind === "starting" || state.kind === "scanning" ? { kind: "scanning" } : state;

    case "camera-failed":
      return state.kind === "starting" || state.kind === "scanning" ? event.failure : state;

    case "decoder-failed":
      return state.kind === "starting" || state.kind === "scanning"
        ? {
            kind: "decoder",
            message: "QR code decoding couldn't start. Use the manual lookup below.",
          }
        : state;

    default:
      return casesHandled(event);
  }
}

/** Return the user-facing error message for a failed scanner state, or null otherwise. */
export function scannerError(state: ScannerState): string | null {
  return "message" in state ? state.message : null;
}

/** Return false only once the scanner is marked unsupported. */
export function scannerSupported(state: ScannerState): boolean {
  return state.kind !== "unsupported";
}
