import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DeleteConfirmationDialog } from "@/components/dashboard/delete-confirmation-dialog";

export function RemoveMemberDialog({
  membershipId,
  memberName,
  children,
}: {
  membershipId: Id<"memberships">;
  memberName: string;
  children: React.ReactElement;
}) {
  const remove = useMutation(api.memberships.remove);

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
      {children}
    </DeleteConfirmationDialog>
  );
}
