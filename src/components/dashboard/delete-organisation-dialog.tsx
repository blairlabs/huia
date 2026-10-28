import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/dashboard/action-confirmation-dialog";

export function DeleteOrganisationDialog({
  orgId,
  onDeleted,
  children,
}: {
  orgId: Id<"organizations">;
  onDeleted?: () => void | Promise<void>;
  children: React.ReactElement;
}) {
  const remove = useMutation(api.organizations.remove);

  return (
    <ActionConfirmationDialog
      title="Delete organisation?"
      description="This will permanently delete this organisation and all its events, registrations, and members. This cannot be undone."
      confirmLabel="Delete organisation"
      pendingLabel="Deleting…"
      errorLabel="Could not delete"
      confirmVariant="destructive"
      onConfirm={async () => {
        await remove({ orgId });
        await onDeleted?.();
      }}
    >
      {children}
    </ActionConfirmationDialog>
  );
}
