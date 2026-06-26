import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DeleteConfirmationDialog } from "@/components/dashboard/delete-confirmation-dialog";

function RemoveMemberAlertDialog({
  membershipId,
  memberName,
  open,
  onOpenChange,
}: {
  membershipId: Id<"memberships">;
  memberName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const remove = useMutation(api.memberships.remove);
  const [pending, setPending] = useState(false);

  async function confirm() {
    setPending(true);
    try {
      await remove({ membershipId });
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove member");
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove member?</AlertDialogTitle>
          <AlertDialogDescription>
            {memberName} will lose access to this organisation. They can be invited again later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? "Removing…" : "Remove member"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function RemoveMemberDialog({
  membershipId,
  memberName,
  children,
  open,
  onOpenChange,
}: {
  membershipId: Id<"memberships">;
  memberName: string;
  children?: React.ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const remove = useMutation(api.memberships.remove);

  if (open !== undefined && onOpenChange !== undefined) {
    return (
      <RemoveMemberAlertDialog
        membershipId={membershipId}
        memberName={memberName}
        open={open}
        onOpenChange={onOpenChange}
      />
    );
  }

  return (
    <DeleteConfirmationDialog
      title="Remove member?"
      description={
        <>{memberName} will lose access to this organisation. They can be invited again later.</>
      }
      confirmLabel="Remove member"
      pendingLabel="Removing…"
      onConfirm={async () => {
        await remove({ membershipId });
      }}
    >
      {children!}
    </DeleteConfirmationDialog>
  );
}
