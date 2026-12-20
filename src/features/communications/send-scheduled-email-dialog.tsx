import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { formatDateTime } from "@/lib/format";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { toast } from "@/lib/toast";

/**
 * Confirmation dialog wrapping a trigger that sends a scheduled Campaign immediately, showing the
 * original scheduled time in the Organisation time zone.
 */
export function SendScheduledEmailDialog({
  campaignId,
  scheduledFor,
  children,
}: {
  campaignId: Id<"emailCampaigns">;
  scheduledFor: number;
  children: React.ReactElement;
}) {
  const sendScheduledNow = useMutation(api.communications.campaigns.sendScheduledNow);
  const timeZone = useOrgTimeZone();

  return (
    <ActionConfirmationDialog
      title="Send this email now?"
      description={
        <>
          It will be sent to everyone registered for the event immediately, instead of on{" "}
          <span className="font-medium">{formatDateTime(scheduledFor, timeZone)}</span>. This cannot
          be undone.
        </>
      }
      confirmLabel="Send now"
      pendingLabel="Sending…"
      errorLabel="Could not send email. Try again."
      onConfirm={async () => {
        await sendScheduledNow({ campaignId });
      }}
      onConfirmed={() => toast.success("Email is sending")}
    >
      {children}
    </ActionConfirmationDialog>
  );
}
