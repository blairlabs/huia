import { SaveIcon, Undo2Icon } from "lucide-react";

import { BaseSubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";

/** Fixed bottom action bar rendered only when `dirty` is true, providing a save submit button and a restore/undo button that calls `onRestore`. */
export function FloatingFormSubmit({
  dirty,
  isSubmitting,
  label,
  pendingLabel,
  restoreLabel,
  onRestore,
}: {
  dirty: boolean;
  isSubmitting: boolean;
  label: string;
  pendingLabel: string;
  restoreLabel: string;
  onRestore: () => void;
}) {
  if (!dirty) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
      <div className="pointer-events-auto flex w-full max-w-md gap-2 rounded-[calc(var(--radius-lg)+0.5rem)] border bg-background/95 p-2 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <Button
          type="button"
          variant="outline"
          className="flex-1"
          disabled={isSubmitting}
          onClick={onRestore}
        >
          <Undo2Icon />
          {restoreLabel}
        </Button>
        <BaseSubmitButton
          className="flex-1"
          disabled={isSubmitting}
          pending={isSubmitting}
          pendingLabel={pendingLabel}
          icon={<SaveIcon />}
        >
          {label}
        </BaseSubmitButton>
      </div>
    </div>
  );
}
