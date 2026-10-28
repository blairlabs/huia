import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toastError } from "@/lib/toast";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type ActionConfirmationDialogBaseProps<TResult> = {
  title: React.ReactNode;
  description: React.ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  confirmVariant?: "default" | "destructive";
  errorLabel?: string;
  onConfirm: () => TResult | Promise<TResult>;
  /** Runs after a successful confirm and after the dialog closes, with the confirm result. */
  onConfirmed?: (result: TResult) => void;
};

type UncontrolledActionConfirmationDialogProps<TResult> =
  ActionConfirmationDialogBaseProps<TResult> & {
    /** Trigger element. Omit when driving the dialog with `open`/`onOpenChange`. */
    children: React.ReactElement;
  };

type ControlledActionConfirmationDialogProps<TResult> =
  ActionConfirmationDialogBaseProps<TResult> & {
    children?: React.ReactElement;
    open: boolean;
    onOpenChange: (open: boolean) => void;
  };

type ActionConfirmationDialogProps<TResult> =
  | UncontrolledActionConfirmationDialogProps<TResult>
  | ControlledActionConfirmationDialogProps<TResult>;

function isControlledActionConfirmationDialog<TResult>(
  props: ActionConfirmationDialogProps<TResult>,
): props is ControlledActionConfirmationDialogProps<TResult> {
  return "open" in props;
}

export function ActionConfirmationDialog<TResult = void>(
  props: ActionConfirmationDialogProps<TResult>,
) {
  const {
    title,
    description,
    confirmLabel,
    pendingLabel = "Confirming…",
    confirmVariant = "default",
    errorLabel = "Action failed",
    onConfirm,
    onConfirmed,
    children,
  } = props;

  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const isControlled = isControlledActionConfirmationDialog(props);
  const open = isControlled ? props.open : uncontrolledOpen;
  const setOpen = isControlled ? props.onOpenChange : setUncontrolledOpen;

  async function confirm() {
    setPending(true);

    try {
      const result = await onConfirm();
      setOpen(false);
      onConfirmed?.(result);
    } catch (err) {
      toastError(err, errorLabel);
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {children ? <AlertDialogTrigger render={children} /> : null}
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button variant={confirmVariant} onClick={confirm} disabled={pending}>
            {pending ? pendingLabel : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
