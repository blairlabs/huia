import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";

export function RemoveMemberDialog({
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

  return (
    <ActionConfirmationDialog
      title="Remove member?"
      description={
        <>{memberName} will lose access to this organisation. They can be invited again later.</>
      }
      confirmLabel="Remove member"
      pendingLabel="Removing…"
      errorLabel="Could not remove member"
      confirmVariant="destructive"
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={async () => {
        await remove({ membershipId });
      }}
    />
  );
}
