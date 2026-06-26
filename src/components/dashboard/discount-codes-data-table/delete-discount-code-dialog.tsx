import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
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
  const [pending, setPending] = useState(false);

  async function confirm() {
    setPending(true);
    try {
      await remove({ discountCodeId: code._id });
      onOpenChange(false);
      toast.success("Discount deleted");
    } catch (err) {
      toastError(err, "Could not delete discount");
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete discount code?</AlertDialogTitle>
          <AlertDialogDescription>
            This will permanently delete code {code.code}. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? "Deleting..." : "Delete code"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
