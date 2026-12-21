import { toast } from "@/lib/toast";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import type { Result } from "effect";
import { batchedRunProgress } from "@/lib/run-batched";
import type { BatchedRunFailure, BatchedRunProgress, BatchedRunResult } from "@/lib/run-batched";

function deleteSuccessMessage(count: number, noun: string, plural: string) {
  if (count === 1) return `${noun.charAt(0).toUpperCase()}${noun.slice(1)} deleted`;

  return `${count} ${plural} deleted`;
}

/**
 * Confirmation dialog for batched bulk deletion that shows a success toast and calls `onDeleted` when all items succeed,
 * or warns with the failing batch's reason and calls `onPartial` with remaining IDs when a batch stops early.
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
  count: number;
  noun: string;
  pluralNoun?: string;
  description: React.ReactNode;
  confirmLabel: string;
  errorLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => Promise<Result.Result<BatchedRunResult<TId>, BatchedRunFailure<TId>>>;
  onDeleted: () => void;
  onPartial: (remainingIds: TId[]) => void;
}) {
  const plural = count === 1 ? noun : (pluralNoun ?? `${noun}s`);

  return (
    <ActionConfirmationDialog<BatchedRunProgress<TId>>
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
      onConfirm={async () => batchedRunProgress(await onDelete())}
      onConfirmed={(result) => {
        if (result.remainingIds.length === 0) {
          toast.success(deleteSuccessMessage(count, noun, plural));
          onDeleted();

          return;
        }

        onPartial(result.remainingIds);
        const totalCount = result.completedIds.length + result.remainingIds.length;
        toast.warning(
          `${result.completedIds.length} of ${totalCount} ${plural} deleted. ${result.remainingIds.length} still selected.`,
          result.failureReason,
        );
      }}
    />
  );
}
