import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";

export function DeleteConfirmationDialog({
  title,
  description,
  confirmLabel,
  pendingLabel = "Deleting…",
  errorLabel = "Could not delete",
  onConfirm,
  onConfirmed,
  children,
  open,
  onOpenChange,
}: {
  title: React.ReactNode;
  description: React.ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  errorLabel?: string;
  onConfirm: () => void | Promise<void>;
  onConfirmed?: () => void;
  children?: React.ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <ActionConfirmationDialog
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      pendingLabel={pendingLabel}
      confirmVariant="destructive"
      errorLabel={errorLabel}
      onConfirm={onConfirm}
      onConfirmed={onConfirmed}
      open={open}
      onOpenChange={onOpenChange}
    >
      {children}
    </ActionConfirmationDialog>
  );
}
