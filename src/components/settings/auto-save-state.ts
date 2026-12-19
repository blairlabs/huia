import { createContext, useContext } from "react";
import { getUserErrorMessage } from "@/lib/errors";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { toast, toastError } from "@/lib/toast";

/** Expected user-facing failure returned by an auto-save callback without reporting it as unexpected. */
export type SaveFailure = { ok: false; message: string };

/** Async return type accepted from auto-save mutation callbacks. */
export type SaveCompletion = Promise<null | void | SaveFailure>;

/** Outcome of an auto-save attempt, carrying a user-facing error message on failure. */
export type SaveResult = { ok: true } | SaveFailure;

/** Aggregate auto-save lifecycle state across concurrent field saves. */
export type SaveState =
  | { kind: "idle" }
  | { kind: "saving"; pending: number; failed: boolean }
  | { kind: "saved" }
  | { kind: "failed" };

/** Lifecycle events dispatched to track concurrent auto-save requests. */
export type SaveEvent =
  | { type: "save-started" }
  | { type: "save-succeeded" }
  | { type: "save-failed" };

/** Error-handling options for an auto-save call, controlling the fallback label and whether errors stay inline instead of toasting. */
export type SaveOptions = { errorLabel: string; inlineError?: boolean };

type AutoSaveContextValue = {
  state: SaveState;
  save: (run: () => SaveCompletion, options: SaveOptions) => Promise<SaveResult>;
};

const IDLE_SAVE_STATE: SaveState = { kind: "idle" };

/** Return the initial idle auto-save state. */
export function initialSaveState(): SaveState {
  return IDLE_SAVE_STATE;
}

/** Reduce auto-save lifecycle events across overlapping saves, resolving to saved or failed only once the last pending save settles. */
export function saveReducer(state: SaveState, event: SaveEvent): SaveState {
  switch (event.type) {
    case "save-started":
      return state.kind === "saving"
        ? { kind: "saving", pending: state.pending + 1, failed: state.failed }
        : { kind: "saving", pending: 1, failed: false };

    case "save-succeeded":
      if (state.kind !== "saving") return state;

      if (state.pending > 1) {
        return { kind: "saving", pending: state.pending - 1, failed: state.failed };
      }

      return state.failed ? { kind: "failed" } : { kind: "saved" };

    case "save-failed":
      if (state.kind !== "saving") return state;

      if (state.pending > 1) {
        return { kind: "saving", pending: state.pending - 1, failed: true };
      }

      return { kind: "failed" };
  }
}

/** Execute a save callback and return a SaveResult, reporting unexpected errors silently when inlineError is true or showing a toast with errorLabel otherwise. */
export async function runSave(
  run: () => SaveCompletion,
  { errorLabel, inlineError = false }: SaveOptions,
): Promise<SaveResult> {
  try {
    const outcome = await run();

    if (outcome) {
      if (!inlineError) toast.error(outcome.message);

      return outcome;
    }

    return { ok: true };
  } catch (err) {
    if (inlineError) reportUnexpectedError(err);
    else toastError(err, errorLabel);

    return { ok: false, message: getUserErrorMessage(err, errorLabel) };
  }
}

/** React context providing aggregate auto-save state and the shared save runner, defaulting to standalone execution via runSave outside a provider. */
export const AutoSaveContext = createContext<AutoSaveContextValue>({
  state: IDLE_SAVE_STATE,
  save: runSave,
});

/** Return the save runner from AutoSaveContext. */
export function useAutoSave() {
  return useContext(AutoSaveContext).save;
}
