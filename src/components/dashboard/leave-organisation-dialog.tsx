import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";

export function LeaveOrganisationDialog({
  orgId,
  orgName,
  onLeft,
  children,
}: {
  orgId: Id<"organizations">;
  orgName: string;
  onLeft?: () => void | Promise<void>;
  children: React.ReactElement;
}) {
  const leave = useMutation(api.memberships.leave);

  return (
    <ActionConfirmationDialog
      title="Leave organisation?"
      description={
        <>You will lose access to {orgName}. You&apos;ll need a new invitation to rejoin.</>
      }
      confirmLabel="Leave organisation"
      pendingLabel="Leaving…"
      errorLabel="Could not leave organisation"
      confirmVariant="destructive"
      onConfirm={async () => {
        await leave({ orgId });
        await onLeft?.();
      }}
    >
      {children}
    </ActionConfirmationDialog>
  );
}
