import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { chunk } from "@/lib/chunk";
import { toastError } from "@/lib/toast";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

const BULK_ACTION_BATCH_SIZE = 100;

type RemoveManyDiscountCodes = (args: {
  discountCodeIds: Id<"discountCodes">[];
}) => Promise<unknown>;

async function removeDiscountCodeBatches(
  removeMany: RemoveManyDiscountCodes,
  discountCodeIds: Id<"discountCodes">[],
) {
  for (const batch of chunk(discountCodeIds, BULK_ACTION_BATCH_SIZE)) {
    await removeMany({ discountCodeIds: batch });
  }
}

function deletedMessage(count: number) {
  return count === 1 ? "Discount code deleted" : `${count} discount codes deleted`;
}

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
  const [pending, setPending] = useState(false);

  async function confirm() {
    setPending(true);
    try {
      await removeDiscountCodeBatches(removeMany, discountCodeIds);
      onOpenChange(false);
      onDeleted();
      toast.success(deletedMessage(discountCodeIds.length));
    } catch (err) {
      toastError(err, "Could not delete discounts");
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete {discountCodeIds.length} discount code
            {discountCodeIds.length === 1 ? "" : "s"}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            This will permanently delete the selected discount codes. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? "Deleting..." : "Delete codes"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
