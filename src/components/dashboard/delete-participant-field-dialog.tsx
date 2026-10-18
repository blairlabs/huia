import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DeleteConfirmationDialog } from "@/components/dashboard/delete-confirmation-dialog";

export function DeleteParticipantFieldDialog({
  fieldId,
  fieldLabel,
  children,
}: {
  fieldId: Id<"participantFields">;
  fieldLabel: string;
  children: React.ReactElement;
}) {
  const archive = useMutation(api.participantFields.archive);

  return (
    <DeleteConfirmationDialog
      title="Delete field?"
      description={
        <>
          This will remove the &ldquo;{fieldLabel}&rdquo; field from the registration form. Existing
          answers to this field will be kept.
        </>
      }
      confirmLabel="Delete field"
      onConfirm={async () => {
        await archive({ fieldId });
      }}
    >
      {children}
    </DeleteConfirmationDialog>
  );
}
