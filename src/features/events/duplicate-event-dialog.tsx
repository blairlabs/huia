import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { toast } from "@/lib/toast";
import { CopyIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { eventNameSchema } from "@/shared/events";
import { SingleFieldDialog } from "@/features/events/single-field-dialog";

export function DuplicateEventDialog({
  eventId,
  eventName,
}: {
  eventId: Id<"events">;
  eventName: string;
}) {
  const duplicate = useMutation(api.events.duplicate);
  const navigate = useNavigate();

  return (
    <SingleFieldDialog
      trigger={
        <Button variant="outline">
          <CopyIcon size={16} />
          Duplicate
        </Button>
      }
      title="Duplicate event"
      description="Copies the event details, Participant Fields, Discount Codes, and Badge Template. Registrations, Waitlist Entries, Checkouts, Tickets, and Campaigns are not copied."
      fieldId="duplicate-event-name"
      fieldLabel="Event name"
      inputProps={{ placeholder: "Monthly Meetup" }}
      initialValue={`Copy of ${eventName}`}
      submitLabel="Duplicate"
      pendingLabel="Duplicating…"
      errorMessage="Could not duplicate event"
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
