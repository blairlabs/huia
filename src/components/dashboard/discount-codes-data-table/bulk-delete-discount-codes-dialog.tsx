import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { chunk } from "@/lib/chunk";
import { BulkDeleteDialog } from "@/components/dashboard/bulk-delete-dialog";

const BULK_ACTION_BATCH_SIZE = 100;

export function BulkDeleteDiscountCodesDialog({
  discountCodeIds,
  open,
  onOpenChange,
  onDeleted,
}: {
  discountCodeIds: Id<"discountCodes">[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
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
      onDelete={async () => {
        for (const batch of chunk(discountCodeIds, BULK_ACTION_BATCH_SIZE)) {
          await removeMany({ discountCodeIds: batch });
        }
      }}
      onDeleted={() => {
        onDeleted();
        const count = discountCodeIds.length;
        toast.success(count === 1 ? "Discount code deleted" : `${count} discount codes deleted`);
      }}
    />
  );
}
