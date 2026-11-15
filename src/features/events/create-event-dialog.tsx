import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { PlusIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { eventNameSchema } from "@/shared/events";
import { SingleFieldDialog } from "@/features/events/single-field-dialog";

export function CreateEventDialog({ compact = false }: { compact?: boolean }) {
  const create = useMutation(api.events.create);
  const navigate = useNavigate();

  return (
    <SingleFieldDialog
      trigger={
        <Button size={compact ? "sm" : "default"} variant={compact ? "outline" : "default"}>
          <PlusIcon size={16} />
          New event
        </Button>
      }
      title="Create event"
      description="You can edit all the details after creating it."
      fieldId="event-name"
      fieldLabel="Event name"
      inputProps={{ placeholder: "Annual Conference 2026" }}
      submitLabel="Create"
      pendingLabel="Creating…"
      errorMessage="Could not create event"
      schema={eventNameSchema}
      onSubmit={async (name) => {
        const eventId = await create({ name });
        await navigate({
          to: "/dashboard/events/$event",
          params: { event: eventId },
        });
      }}
    />
  );
}
