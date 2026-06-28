import { HugeiconsIcon } from "@hugeicons/react";
import { SaveIcon, Undo02Icon } from "@hugeicons/core-free-icons";
import type { ComponentProps, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type FloatingFormSubmitProps = Omit<ComponentProps<typeof Button>, "children"> & {
  dirty: boolean;
  isSubmitting?: boolean;
  label?: ReactNode;
  pendingLabel?: ReactNode;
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
      <HugeiconsIcon icon={Undo02Icon} size={16} />
      {restoreLabel}
    </Button>
  );
}

function FloatingFormSaveButton({
  type,
  className,
  disabled,
  isSubmitting,
  label,
  pendingLabel,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  isSubmitting: boolean;
  label: ReactNode;
  pendingLabel: ReactNode;
}) {
  return (
    <Button type={type} className={cn("flex-1", className)} disabled={disabled} {...props}>
      <HugeiconsIcon icon={SaveIcon} size={16} />
      {isSubmitting ? pendingLabel : label}
    </Button>
  );
}

export function FloatingFormSubmit({
  dirty,
  isSubmitting = false,
  label = "Save changes",
  pendingLabel = "Saving...",
  restoreLabel = "Undo changes",
  onRestore,
  className,
  type = "submit",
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
          type={type}
          className={className}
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
