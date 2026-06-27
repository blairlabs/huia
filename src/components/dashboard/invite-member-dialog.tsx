import { useAction } from "convex/react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { SingleFieldDialog } from "@/components/dashboard/single-field-dialog";

export function InviteMemberDialog({ orgId }: { orgId: Id<"organizations"> }) {
  const inviteMember = useAction(api.workos.inviteMember);

  return (
    <SingleFieldDialog
      trigger={
        <Button>
          <HugeiconsIcon icon={Add01Icon} size={16} />
          Invite member
        </Button>
      }
      title="Invite a member"
      description="They'll receive an email to join this organisation."
      fieldId="invite-email"
      fieldLabel="Email address"
      inputProps={{ type: "email", placeholder: "teammate@example.com" }}
      submitLabel="Send invitation"
      pendingLabel="Sending…"
      errorMessage="Could not send invitation"
      onSubmit={async (email) => {
        await inviteMember({ orgId, email });
        toast.success(`Invitation sent to ${email}`);
      }}
    />
  );
}
