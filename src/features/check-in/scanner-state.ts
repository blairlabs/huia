export type ScannerFailure =
  | { status: "denied"; message: string }
  | { status: "no-camera"; message: string }
  | { status: "in-use"; message: string }
  | { status: "failed"; message: string };

export type ScannerState =
  | { status: "unsupported" }
  | { status: "starting" }
  | { status: "scanning" }
  | ScannerFailure;

export type ScannerEvent =
  | { type: "unsupported" }
  | { type: "stream-started" }
  | { type: "camera-error"; failure: ScannerFailure };

export function startingScannerState(): ScannerState {
  return { status: "starting" };
}

export function cameraFailureForName(name: string): ScannerFailure {
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return { status: "denied", message: "Camera access was denied." };

    case "NotFoundError":
    case "OverconstrainedError":
      return { status: "no-camera", message: "No usable camera was found." };

    case "NotReadableError":
      return { status: "in-use", message: "The camera is already in use." };

    default:
      return { status: "failed", message: "The camera could not be started." };
  }
}

export function scannerReducer(state: ScannerState, event: ScannerEvent): ScannerState {
  switch (event.type) {
    case "unsupported":
      return { status: "unsupported" };

    case "stream-started":
      return state.status === "starting" || state.status === "scanning"
        ? { status: "scanning" }
        : state;

    case "camera-error":
      return state.status === "starting" || state.status === "scanning" ? event.failure : state;
  }
}

export function scannerError(state: ScannerState): string | null {
  return "message" in state ? state.message : null;
}

export function scannerSupported(state: ScannerState): boolean {
  return state.status !== "unsupported";
}
