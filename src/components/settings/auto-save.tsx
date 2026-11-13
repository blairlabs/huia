import { PendingLabel } from "@/components/pending-label";
import { createContext, useCallback, useContext, useMemo, useReducer, type ReactNode } from "react";
import { CheckIcon, TriangleAlertIcon } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { getUserErrorMessage } from "@/lib/errors";
import { toastError } from "@/lib/toast";
import type { SaveCompletion } from "@/components/settings/auto-save-controls";

export type SaveResult = { ok: true } | { ok: false; message: string };

export type SaveState =
  | { status: "idle" }
  | { status: "saving"; pending: number; failed: boolean }
  | { status: "saved" }
  | { status: "failed" };

export type SaveEvent =
  | { type: "save-started" }
  | { type: "save-succeeded" }
  | { type: "save-failed" };

type SaveOptions = { errorLabel: string; inlineError?: boolean };

type AutoSaveContextValue = {
  state: SaveState;
  save: (run: () => SaveCompletion, options: SaveOptions) => Promise<SaveResult>;
};

const IDLE_SAVE_STATE: SaveState = { status: "idle" };

export function idleSaveState(): SaveState {
  return IDLE_SAVE_STATE;
}

export function saveReducer(state: SaveState, event: SaveEvent): SaveState {
  switch (event.type) {
    case "save-started":
      return state.status === "saving"
        ? { status: "saving", pending: state.pending + 1, failed: state.failed }
        : { status: "saving", pending: 1, failed: false };

    case "save-succeeded":
      if (state.status !== "saving") return state;

      if (state.pending > 1) {
        return { status: "saving", pending: state.pending - 1, failed: state.failed };
      }

      return state.failed ? { status: "failed" } : { status: "saved" };

    case "save-failed":
      if (state.status !== "saving") return state;

      if (state.pending > 1) {
        return { status: "saving", pending: state.pending - 1, failed: true };
      }

      return { status: "failed" };
  }
}

async function runSave(
  run: () => SaveCompletion,
  { errorLabel, inlineError = false }: SaveOptions,
): Promise<SaveResult> {
  try {
    await run();

    return { ok: true };
  } catch (err) {
    if (!inlineError) toastError(err, errorLabel);

    return { ok: false, message: getUserErrorMessage(err, errorLabel) };
  }
}

const AutoSaveContext = createContext<AutoSaveContextValue>({
  state: IDLE_SAVE_STATE,
  save: runSave,
});

export function AutoSaveProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(saveReducer, idleSaveState());

  const save = useCallback(async (run: () => SaveCompletion, options: SaveOptions) => {
    dispatch({ type: "save-started" });
    const result = await runSave(run, options);
    dispatch({ type: result.ok ? "save-succeeded" : "save-failed" });

    return result;
  }, []);

  const value = useMemo(() => ({ state, save }), [state, save]);

  return <AutoSaveContext value={value}>{children}</AutoSaveContext>;
}

export function useAutoSave() {
  return useContext(AutoSaveContext).save;
}

export function SaveStatus() {
  const { state } = useContext(AutoSaveContext);
  const pending = state.status === "saving" ? state.pending : 0;
  const failed = state.status === "failed";

  return (
    <output
      className={cn(
        "flex items-center gap-1.5 text-xs",
        failed ? "text-destructive-foreground" : "text-muted-foreground",
      )}
      aria-live="polite"
    >
      {failed ? (
        <TriangleAlertIcon className="size-3.5" aria-hidden="true" />
      ) : pending > 0 ? (
        <Spinner className="size-3.5" aria-hidden="true" />
      ) : (
        <CheckIcon className="size-3.5" />
      )}
      {failed ? (
        <span>Changes could not be saved</span>
      ) : (
        <PendingLabel
          pending={pending > 0}
          label="Changes save automatically"
          pendingLabel="Saving…"
        />
      )}
    </output>
  );
}
