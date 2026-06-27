import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { toastError } from "@/lib/toast";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Controlled dialog wrapping a form. Owns the pending state, submit handling,
 * error toast, and reset-on-open. Callers render their own fields as children
 * and supply the submit mutation via `onSubmit`.
 */
export function FormDialog({
  open,
  onOpenChange,
  title,
  contentClassName,
  submitLabel,
  pendingLabel = "Saving…",
  errorLabel = "Could not save",
  submitDisabled = false,
  onReset,
  onSubmit,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  contentClassName?: string;
  submitLabel: string;
  pendingLabel?: string;
  errorLabel?: string;
  submitDisabled?: boolean;
  /** Runs when the dialog opens, to reset form state to its initial values. */
  onReset?: () => void;
  /** Performs the mutation. The dialog closes on success. */
  onSubmit: () => Promise<void>;
  children: React.ReactNode;
}) {
  const [pending, setPending] = useState(false);
  const wasOpen = useRef(open);

  useEffect(() => {
    if (open && !wasOpen.current) {
      onReset?.();
    }
    wasOpen.current = open;
  }, [open, onReset]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitDisabled) return;
    setPending(true);
    try {
      await onSubmit();
      onOpenChange(false);
    } catch (err) {
      toastError(err, errorLabel);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (next) onReset?.();
      }}
    >
      <DialogContent className={contentClassName}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          {children}
          <DialogFooter>
            <Button type="submit" disabled={pending || submitDisabled}>
              {pending ? pendingLabel : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
