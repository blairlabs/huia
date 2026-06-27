import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { DeleteConfirmationDialog } from "@/components/dashboard/delete-confirmation-dialog";
import type { DiscountCode } from "./types";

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
    <DeleteConfirmationDialog
      title="Delete discount code?"
      description={<>This will permanently delete code {code.code}. This cannot be undone.</>}
      confirmLabel="Delete code"
      errorLabel="Could not delete discount"
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={async () => {
        await remove({ discountCodeId: code._id });
      }}
      onConfirmed={() => toast.success("Discount deleted")}
    />
  );
}
