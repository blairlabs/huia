import { toast } from "sonner";
import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";
import type { BatchedRunResult } from "@/lib/run-batched";

/**
 * Confirmation dialog for deleting a selection of rows. Owns the open/pending
 * state, confirmation UI, and result toasts. The caller supplies the batched
 * deletion via `onDelete`, and receives the rows still present after a partial
 * failure so it can keep them selected.
 */
export function BulkDeleteDialog<TId>({
  count,
  noun,
  pluralNoun,
  description,
  confirmLabel,
  errorLabel,
  open,
  onOpenChange,
  onDelete,
  onDeleted,
  onPartial,
}: {
  /** Number of selected rows, used for pluralised title and toast. */
  count: number;
  /** Singular noun, e.g. "discount code" or "participant". */
  noun: string;
  /** Plural noun when adding "s" is wrong, e.g. "waitlist entries". */
  pluralNoun?: string;
  description: React.ReactNode;
  confirmLabel: string;
  errorLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Runs the batched delete and reports what completed and what remains. */
  onDelete: () => Promise<BatchedRunResult<TId>>;
  /** Runs after every selected row is deleted. */
  onDeleted: () => void;
  /** Runs with the ids still present after a partial delete. */
  onPartial: (remainingIds: TId[]) => void;
}) {
  const plural = count === 1 ? noun : (pluralNoun ?? `${noun}s`);

  return (
    <ActionConfirmationDialog<BatchedRunResult<TId>>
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
      onConfirmed={(result) => {
        if (result.remainingIds.length === 0) {
          onDeleted();

          return;
        }

        onPartial(result.remainingIds);
        const totalCount = result.completedIds.length + result.remainingIds.length;
        toast.warning(
          `${result.completedIds.length} of ${totalCount} ${plural} deleted. ${result.remainingIds.length} still selected.`,
        );
      }}
    />
  );
}
