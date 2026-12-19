import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toastError } from "@/lib/toast";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogPopup,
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
  onConfirmed?: (result: TResult) => void;
};

type UncontrolledActionConfirmationDialogProps<TResult> =
  ActionConfirmationDialogBaseProps<TResult> & {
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

/** Confirmation alert dialog supporting controlled or trigger-driven open state, async confirmation with pending state, and error toasts. */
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
    } catch (cause) {
      toastError(cause, errorLabel);
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {children ? <AlertDialogTrigger render={children} /> : null}
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose disabled={pending} render={<Button variant="ghost" />}>
            Cancel
          </AlertDialogClose>
          <Button variant={confirmVariant} onClick={confirm} disabled={pending}>
            {pending ? pendingLabel : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
