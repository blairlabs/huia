import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { toast } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { eventNameSchema } from "@/shared/events";
import { SingleFieldDialog } from "@/features/events/single-field-dialog";

/** Controlled dialog that duplicates an Event under a new name and navigates to the copy; copies details, Participant Fields, Discount Codes, and the Badge Template but no Registrations, Waitlist Entries, Checkouts, Tickets, or Campaigns. */
export function DuplicateEventDialog({
  eventId,
  eventName,
  open,
  onOpenChange,
}: {
  eventId: Id<"events">;
  eventName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const duplicate = useMutation(api.events.edit.duplicate);
  const navigate = useNavigate();

  return (
    <SingleFieldDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Duplicate event"
      description="Copies the event details, participant fields, discount codes, and badge template. Registrations, waitlist entries, checkouts, tickets, and campaigns are not copied."
      fieldId="duplicate-event-name"
      fieldLabel="Event name"
      inputProps={{ placeholder: "Monthly Meetup" }}
      initialValue={`Copy of ${eventName}`}
      submitLabel="Duplicate"
      pendingLabel="Duplicating…"
      errorMessage="Could not duplicate event. Try again."
      schema={eventNameSchema}
      onSubmit={async (name) => {
        const duplicatedEventId = await duplicate({ eventId, name });
        toast.success("Event duplicated");
        await navigate({
          to: "/dashboard/events/$event",
          params: { event: duplicatedEventId },
        });
      }}
    />
  );
}
