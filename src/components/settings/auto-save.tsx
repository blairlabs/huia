import { useCallback, useContext, useMemo, useReducer } from "react";
import type { ReactNode } from "react";
import { CheckIcon, TriangleAlertIcon } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/text";
import { IconText } from "@/components/icon-text";
import {
  AutoSaveContext,
  initialSaveState,
  runSave,
  saveReducer,
} from "@/components/settings/auto-save-state";
import type { SaveCompletion, SaveOptions, SaveState } from "@/components/settings/auto-save-state";
import { casesHandled } from "@/shared/defects";

/** Provide shared auto-save tracking state and a save runner to descendant settings controls. */
export function AutoSaveProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(saveReducer, initialSaveState());

  const save = useCallback(async (run: () => SaveCompletion, options: SaveOptions) => {
    dispatch({ type: "save-started" });
    const result = await runSave(run, options);
    dispatch({ type: result.ok ? "save-succeeded" : "save-failed" });

    return result;
  }, []);

  const value = useMemo(() => ({ state, save }), [state, save]);

  return <AutoSaveContext value={value}>{children}</AutoSaveContext>;
}

const SAVE_STATUS_LABELS = {
  failed: "Changes could not be saved",
  saving: "Saving…",
  saved: "Changes save automatically",
} as const;

type SaveStatusKind = keyof typeof SAVE_STATUS_LABELS;

function saveStatusKind(state: SaveState): SaveStatusKind {
  if (state.kind === "failed") return "failed";

  if (state.kind === "saving" && state.pending > 0) return "saving";

  return "saved";
}

function SaveStatusIcon({ status }: { status: SaveStatusKind }) {
  switch (status) {
    case "failed":
      return <TriangleAlertIcon className="size-3.5" aria-hidden="true" />;
    case "saving":
      return <Spinner className="size-3.5" aria-hidden="true" />;
    case "saved":
      return <CheckIcon className="size-3.5" />;
    default:
      return casesHandled(status);
  }
}

const SAVE_STATUS_KINDS: readonly SaveStatusKind[] = ["saved", "saving", "failed"];

function SaveStatusLine({ status }: { status: SaveStatusKind }) {
  return (
    <Text as="span" variant={status === "failed" ? "error" : "caption"}>
      <IconText icon={<SaveStatusIcon status={status} />} className="gap-1.5 whitespace-nowrap">
        {SAVE_STATUS_LABELS[status]}
      </IconText>
    </Text>
  );
}

/** Live status indicator for AutoSaveContext that displays saving, saved, or failure state without layout shift. */
export function SaveStatus() {
  const { state } = useContext(AutoSaveContext);
  const status = saveStatusKind(state);

  return (
    <span className="grid w-fit sm:justify-items-end">
      {SAVE_STATUS_KINDS.map((kind) => (
        <span key={kind} aria-hidden="true" className="invisible col-start-1 row-start-1">
          <SaveStatusLine status={kind} />
        </span>
      ))}
      <output aria-live="polite" className="col-start-1 row-start-1">
        <SaveStatusLine status={status} />
      </output>
    </span>
  );
}
