export type ScannerFailure =
  | { kind: "denied"; message: string }
  | { kind: "no-camera"; message: string }
  | { kind: "in-use"; message: string }
  | { kind: "failed"; message: string }
  | { kind: "decoder"; message: string };

export type ScannerState =
  | { kind: "unsupported" }
  | { kind: "starting" }
  | { kind: "scanning" }
  | ScannerFailure;

export type ScannerEvent =
  | { type: "camera-unsupported" }
  | { type: "stream-started" }
  | { type: "camera-failed"; failure: ScannerFailure }
  | { type: "decoder-failed" };

export function initialScannerState(): ScannerState {
  return { kind: "starting" };
}

export function cameraFailureForName(name: string): ScannerFailure {
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return { kind: "denied", message: "Camera access was denied." };

    case "NotFoundError":
    case "OverconstrainedError":
      return { kind: "no-camera", message: "No usable camera was found." };

    case "NotReadableError":
      return { kind: "in-use", message: "The camera is already in use." };

    default:
      return { kind: "failed", message: "The camera could not be started." };
  }
}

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
        ? { kind: "decoder", message: "QR code decoding couldn't start." }
        : state;
  }
}

export function scannerError(state: ScannerState): string | null {
  return "message" in state ? state.message : null;
}

export function scannerSupported(state: ScannerState): boolean {
  return state.kind !== "unsupported";
}
