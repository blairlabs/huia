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

type ActionConfirmationDialogBaseProps = {
  title: React.ReactNode;
  description: React.ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  confirmVariant?: "default" | "destructive";
  errorLabel?: string;
  onConfirm: () => void | Promise<void>;
  /** Runs after a successful confirm and after the dialog closes. */
  onConfirmed?: () => void;
};

type UncontrolledActionConfirmationDialogProps = ActionConfirmationDialogBaseProps & {
  /** Trigger element. Omit when driving the dialog with `open`/`onOpenChange`. */
  children: React.ReactElement;
};

type ControlledActionConfirmationDialogProps = ActionConfirmationDialogBaseProps & {
  children?: React.ReactElement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function isControlledActionConfirmationDialog(
  props: UncontrolledActionConfirmationDialogProps | ControlledActionConfirmationDialogProps,
): props is ControlledActionConfirmationDialogProps {
  return "open" in props;
}

export function ActionConfirmationDialog(
  props: UncontrolledActionConfirmationDialogProps | ControlledActionConfirmationDialogProps,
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
      await onConfirm();
      setOpen(false);
      onConfirmed?.();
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
