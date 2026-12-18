import { SaveIcon, Undo2Icon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { BaseSubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type FloatingFormSubmitProps = Omit<
  ComponentProps<typeof BaseSubmitButton>,
  "children" | "icon" | "pending" | "pendingLabel"
> & {
  dirty: boolean;
  isSubmitting?: boolean;
  label?: string;
  pendingLabel?: string;
  restoreLabel?: ReactNode;
  onRestore?: () => void;
};

function FloatingFormRestoreButton({
  disabled,
  isSubmitting,
  restoreLabel,
  onRestore,
}: {
  disabled?: boolean;
  isSubmitting: boolean;
  restoreLabel: ReactNode;
  onRestore: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      className="flex-1"
      disabled={disabled || isSubmitting}
      onClick={onRestore}
    >
      <Undo2Icon />
      {restoreLabel}
    </Button>
  );
}

function FloatingFormSaveButton({
  className,
  disabled,
  isSubmitting,
  label,
  pendingLabel,
  ...props
}: Omit<ComponentProps<typeof BaseSubmitButton>, "children" | "icon" | "pending"> & {
  isSubmitting: boolean;
  label: string;
  pendingLabel: string;
}) {
  return (
    <BaseSubmitButton
      className={className}
      disabled={disabled}
      pending={isSubmitting}
      pendingLabel={pendingLabel}
      icon={<SaveIcon />}
      {...props}
    >
      {label}
    </BaseSubmitButton>
  );
}

/** Fixed bottom action bar rendered only when `dirty` is true, providing a save submit button and an optional restore/undo button via `onRestore`. */
export function FloatingFormSubmit({
  dirty,
  isSubmitting = false,
  label = "Save changes",
  pendingLabel = "Saving…",
  restoreLabel = "Undo changes",
  onRestore,
  className,
  disabled,
  ...props
}: FloatingFormSubmitProps) {
  if (!dirty) return null;

  const submitDisabled = disabled || isSubmitting;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
      <div className="pointer-events-auto flex w-full max-w-md gap-2 rounded-[calc(var(--radius-lg)+0.5rem)] border bg-background/95 p-2 shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/80">
        {onRestore ? (
          <FloatingFormRestoreButton
            disabled={disabled}
            isSubmitting={isSubmitting}
            restoreLabel={restoreLabel}
            onRestore={onRestore}
          />
        ) : null}
        <FloatingFormSaveButton
          className={cn("flex-1", className)}
          disabled={submitDisabled}
          isSubmitting={isSubmitting}
          label={label}
          pendingLabel={pendingLabel}
          {...props}
        />
      </div>
    </div>
  );
}
