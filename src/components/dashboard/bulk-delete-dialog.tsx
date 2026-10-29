import { toast } from "sonner";
import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";
import type { BatchedRunResult } from "@/lib/run-batched";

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
  onDelete: () => Promise<BatchedRunResult<TId>>;
  onDeleted: () => void;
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
