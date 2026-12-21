import { useConvex, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { BULK_ACTION_BATCH_SIZE, runBatched } from "@/lib/run-batched";
import { runClientEffect } from "@/lib/run-client-effect";
import { BulkDeleteDialog } from "@/components/bulk-delete-dialog";

/** Confirms deletion of the selected Discount Codes in batches and reports any IDs left undeleted after a partial failure. */
export function BulkDeleteDiscountCodesDialog({
  discountCodeIds,
  open,
  onOpenChange,
  onDeleted,
  onPartial,
}: {
  discountCodeIds: Id<"discountCodes">[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
  onPartial: (remainingIds: Id<"discountCodes">[]) => void;
}) {
  const convex = useConvex();
  const removeMany = useMutation(api.discountCodes.removeMany);

  return (
    <BulkDeleteDialog
      count={discountCodeIds.length}
      noun="discount code"
      description="This will permanently delete the selected discount codes. This cannot be undone."
      confirmLabel="Delete codes"
      errorLabel="Could not delete discounts"
      open={open}
      onOpenChange={onOpenChange}
      onDelete={() =>
        runClientEffect(
          runBatched(convex, discountCodeIds, BULK_ACTION_BATCH_SIZE, (batch, auditBatchId) =>
            removeMany({ auditBatchId, discountCodeIds: batch }),
          ),
        )
      }
      onDeleted={onDeleted}
      onPartial={onPartial}
    />
  );
}
