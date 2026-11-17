import { createContext, useContext } from "react";
import { getUserErrorMessage } from "@/lib/errors";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { toastError } from "@/lib/toast";

export type SaveCompletion = Promise<null | void>;

export type SaveResult = { ok: true } | { ok: false; message: string };

export type SaveState =
  | { kind: "idle" }
  | { kind: "saving"; pending: number; failed: boolean }
  | { kind: "saved" }
  | { kind: "failed" };

export type SaveEvent =
  | { type: "save-started" }
  | { type: "save-succeeded" }
  | { type: "save-failed" };

export type SaveOptions = { errorLabel: string; inlineError?: boolean };

type AutoSaveContextValue = {
  state: SaveState;
  save: (run: () => SaveCompletion, options: SaveOptions) => Promise<SaveResult>;
};

const IDLE_SAVE_STATE: SaveState = { kind: "idle" };

export function initialSaveState(): SaveState {
  return IDLE_SAVE_STATE;
}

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

export async function runSave(
  run: () => SaveCompletion,
  { errorLabel, inlineError = false }: SaveOptions,
): Promise<SaveResult> {
  try {
    await run();

    return { ok: true };
  } catch (err) {
    if (inlineError) reportUnexpectedError(err);
    else toastError(err, errorLabel);

    return { ok: false, message: getUserErrorMessage(err, errorLabel) };
  }
}

export const AutoSaveContext = createContext<AutoSaveContextValue>({
  state: IDLE_SAVE_STATE,
  save: runSave,
});

export function useAutoSave() {
  return useContext(AutoSaveContext).save;
}
