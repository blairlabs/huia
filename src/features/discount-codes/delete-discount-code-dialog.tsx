import { useMutation } from "convex/react";
import { toast } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import type { DiscountCode } from "@/features/discount-codes/discount-code-types";

/** Confirms and permanently deletes one Discount Code, showing a success toast on completion. */
export function DeleteDiscountCodeDialog({
  code,
  open,
  onOpenChange,
}: {
  code: DiscountCode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const remove = useMutation(api.discountCodes.remove);

  return (
    <ActionConfirmationDialog
      title="Delete discount code?"
      description={<>This will permanently delete code {code.code}. This cannot be undone.</>}
      confirmLabel="Delete code"
      pendingLabel="Deleting…"
      confirmVariant="destructive"
      errorLabel="Could not delete discount. Try again."
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={async () => {
        await remove({ discountCodeId: code._id });
      }}
      onConfirmed={() => toast.success("Discount deleted")}
    />
  );
}
