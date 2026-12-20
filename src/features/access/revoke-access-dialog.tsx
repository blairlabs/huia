import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { toast } from "@/lib/toast";
import { membershipRoleLabel } from "@/shared/permissions";
import type { MembershipRole } from "@/shared/permissions";

/** Confirmation dialog that revokes a Membership so the person loses access while earlier check-ins stay attributed to them. */
export function RevokeAccessDialog({
  membershipId,
  name,
  role,
  open,
  onOpenChange,
}: {
  membershipId: Id<"memberships">;
  name: string;
  role: MembershipRole;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const revoke = useMutation(api.memberships.revoke);

  return (
    <ActionConfirmationDialog
      title="Revoke access?"
      description={
        <>
          {name} will lose {membershipRoleLabel(role).toLowerCase()} access to the organisation.
          Their earlier check-ins stay attributed to them, and an admin can grant access again
          later.
        </>
      }
      confirmLabel="Revoke access"
      confirmVariant="destructive"
      pendingLabel="Revoking…"
      errorLabel="Could not revoke access. Try again."
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={async () => {
        await revoke({ membershipId });
        toast.success("Access revoked");
      }}
    />
  );
}
