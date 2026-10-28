import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";

type DeleteConfirmationDialogBaseProps<TResult> = {
  title: React.ReactNode;
  description: React.ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  errorLabel?: string;
  onConfirm: () => TResult | Promise<TResult>;
  onConfirmed?: (result: TResult) => void;
};

type UncontrolledDeleteConfirmationDialogProps<TResult> =
  DeleteConfirmationDialogBaseProps<TResult> & {
    children: React.ReactElement;
  };

type ControlledDeleteConfirmationDialogProps<TResult> =
  DeleteConfirmationDialogBaseProps<TResult> & {
    children?: React.ReactElement;
    open: boolean;
    onOpenChange: (open: boolean) => void;
  };

type DeleteConfirmationDialogProps<TResult> =
  | UncontrolledDeleteConfirmationDialogProps<TResult>
  | ControlledDeleteConfirmationDialogProps<TResult>;

function isControlledDeleteConfirmationDialog<TResult>(
  props: DeleteConfirmationDialogProps<TResult>,
): props is ControlledDeleteConfirmationDialogProps<TResult> {
  return "open" in props;
}

export function DeleteConfirmationDialog<TResult = void>(
  props: DeleteConfirmationDialogProps<TResult>,
) {
  const {
    title,
    description,
    confirmLabel,
    pendingLabel = "Deleting…",
    errorLabel = "Could not delete",
    onConfirm,
    onConfirmed,
  } = props;

  const common = {
    title,
    description,
    confirmLabel,
    pendingLabel,
    confirmVariant: "destructive" as const,
    errorLabel,
    onConfirm,
    onConfirmed,
  };

  if (isControlledDeleteConfirmationDialog(props)) {
    return (
      <ActionConfirmationDialog {...common} open={props.open} onOpenChange={props.onOpenChange}>
        {props.children}
      </ActionConfirmationDialog>
    );
  }

  return <ActionConfirmationDialog {...common}>{props.children}</ActionConfirmationDialog>;
}
