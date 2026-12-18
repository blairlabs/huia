import { Link } from "@tanstack/react-router";
import { MailIcon } from "lucide-react";
import type { Id } from "@/convex/_generated/dataModel";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

/**
 * Empty state for an Event with no Campaigns, linking Admins to the composer and telling other
 * viewers that only Admins can send emails.
 */
export function NoEmailsEmptyState({
  eventId,
  isAdmin,
}: {
  eventId: Id<"events">;
  isAdmin: boolean;
}) {
  return (
    <EmptyState
      bordered
      icon={MailIcon}
      title="No emails yet"
      description={
        isAdmin
          ? "Compose an email to send to everyone registered for this event."
          : "Only admins can send emails."
      }
      action={
        isAdmin ? (
          <Button
            size="sm"
            variant="outline"
            render={
              <Link to="/dashboard/events/$event/communications/new" params={{ event: eventId }} />
            }
          >
            <MailIcon />
            New email
          </Button>
        ) : undefined
      }
    />
  );
}
