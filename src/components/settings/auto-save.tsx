import { PendingLabel } from "@/components/pending-label";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { CheckIcon } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { getUserErrorMessage } from "@/lib/errors";
import { toastError } from "@/lib/toast";
import type { SaveCompletion } from "@/components/settings/auto-save-controls";

export type SaveResult = { ok: true } | { ok: false; message: string };

type SaveOptions = { errorLabel: string; inlineError?: boolean };

type AutoSaveContextValue = {
  pending: number;
  save: (run: () => SaveCompletion, options: SaveOptions) => Promise<SaveResult>;
};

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

const AutoSaveContext = createContext<AutoSaveContextValue>({ pending: 0, save: runSave });

export function AutoSaveProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState(0);

  const save = useCallback(async (run: () => SaveCompletion, options: SaveOptions) => {
    setPending((count) => count + 1);

    try {
      return await runSave(run, options);
    } finally {
      setPending((count) => count - 1);
    }
  }, []);

  const value = useMemo(() => ({ pending, save }), [pending, save]);

  return <AutoSaveContext value={value}>{children}</AutoSaveContext>;
}

export function useAutoSave() {
  return useContext(AutoSaveContext).save;
}

export function SaveStatus() {
  const { pending } = useContext(AutoSaveContext);

  return (
    <output className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
      {pending > 0 ? (
        <Spinner className="size-3.5" aria-hidden="true" />
      ) : (
        <CheckIcon className="size-3.5" />
      )}
      <PendingLabel
        pending={pending > 0}
        label="Changes save automatically"
        pendingLabel="Saving…"
        className="justify-items-start"
      />
    </output>
  );
}
