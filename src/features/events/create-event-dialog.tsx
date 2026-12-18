import { useNavigate, useRouter } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { PlusIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { eventNameSchema } from "@/shared/events";
import { SingleFieldDialog } from "@/features/events/single-field-dialog";

/** Trigger button and dialog that creates a Draft Event by name and navigates to its dashboard page; `compact` renders a smaller outline trigger. */
export function CreateEventDialog({ compact = false }: { compact?: boolean }) {
  const create = useMutation(api.events.edit.create);
  const navigate = useNavigate();
  const router = useRouter();

  return (
    <SingleFieldDialog
      trigger={
        <Button size={compact ? "sm" : "default"} variant={compact ? "outline" : "default"}>
          <PlusIcon />
          New event
        </Button>
      }
      title="Create event"
      fieldId="event-name"
      fieldLabel="Event name"
      inputProps={{ placeholder: "Annual Conference 2026" }}
      submitLabel="Create"
      pendingLabel="Creating…"
      errorMessage="Could not create event"
      schema={eventNameSchema}
      onSubmit={async (name) => {
        const eventId = await create({ name });

        await router
          .preloadRoute({
            to: "/dashboard/events/$event",
            params: { event: eventId },
          })
          .catch(() => undefined);

        await navigate({
          to: "/dashboard/events/$event",
          params: { event: eventId },
        });
      }}
    />
  );
}
