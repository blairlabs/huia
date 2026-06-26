import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";

export function DeleteConfirmationDialog({
  title,
  description,
  confirmLabel,
  pendingLabel = "Deleting…",
  onConfirm,
  children,
}: {
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  onConfirm: () => void | Promise<void>;
  children: React.ReactElement;
}) {
  return (
    <ActionConfirmationDialog
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      pendingLabel={pendingLabel}
      confirmVariant="destructive"
      errorLabel="Could not delete"
      onConfirm={onConfirm}
    >
      {children}
    </ActionConfirmationDialog>
  );
}
