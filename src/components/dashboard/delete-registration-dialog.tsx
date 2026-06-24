import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DeleteConfirmationDialog } from "@/components/dashboard/delete-confirmation-dialog";

export function DeleteRegistrationDialog({
  registrationId,
  attendeeName,
  children,
}: {
  registrationId: Id<"registrations">;
  attendeeName: string;
  children: React.ReactElement;
}) {
  const remove = useMutation(api.registrations.remove);

  return (
    <DeleteConfirmationDialog
      title="Delete registration?"
      description={
        <>
          This will permanently delete {attendeeName}&apos;s registration and ticket. This cannot be
          undone.
        </>
      }
      confirmLabel="Delete registration"
      onConfirm={async () => {
        await remove({ registrationId });
      }}
    >
      {children}
    </DeleteConfirmationDialog>
  );
}
