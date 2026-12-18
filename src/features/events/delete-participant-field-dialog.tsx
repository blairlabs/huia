import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";

/** Confirmation dialog wrapping a trigger that archives a Participant Field so it leaves the registration form while existing answers are kept. */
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
    <ActionConfirmationDialog
      title="Delete field?"
      description={
        <>
          This will remove the &ldquo;{fieldLabel}&rdquo; field from the registration form. Existing
          answers to this field will be kept.
        </>
      }
      confirmLabel="Delete field"
      pendingLabel="Deleting…"
      errorLabel="Could not delete"
      confirmVariant="destructive"
      onConfirm={async () => {
        await archive({ fieldId });
      }}
    >
      {children}
    </ActionConfirmationDialog>
  );
}
