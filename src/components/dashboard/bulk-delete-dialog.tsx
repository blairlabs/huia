import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";

/**
 * Confirmation dialog for deleting a selection of rows. Owns the open/pending
 * state, confirmation UI, and success/error toasts. The caller supplies the
 * actual deletion (typically a batched mutation) via `onDelete`.
 */
export function BulkDeleteDialog({
  count,
  noun,
  description,
  confirmLabel,
  errorLabel,
  open,
  onOpenChange,
  onDelete,
  onDeleted,
}: {
  /** Number of selected rows, used for pluralised title and toast. */
  count: number;
  /** Singular noun, e.g. "discount code" or "participant". */
  noun: string;
  description: React.ReactNode;
  confirmLabel: string;
  errorLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => Promise<void>;
  onDeleted: () => void;
}) {
  const plural = count === 1 ? noun : `${noun}s`;

  return (
    <ActionConfirmationDialog
      title={
        <>
          Delete {count} {plural}?
        </>
      }
      description={description}
      confirmLabel={confirmLabel}
      pendingLabel="Deleting…"
      confirmVariant="destructive"
      errorLabel={errorLabel}
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={onDelete}
      onConfirmed={onDeleted}
    />
  );
}
