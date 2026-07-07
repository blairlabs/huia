import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Skeleton } from "@/components/ui/skeleton";
import { ComposeForm } from "@/components/dashboard/communications/compose-form";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/$org/events/$event/communications/new")({
  component: NewEmail,
});

function NewEmail() {
  const { eventId } = useEvent();
  const { org } = Route.useParams();
  const composeData = useQuery(api.communications.composeData, { eventId });

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Link
          to="/dashboard/$org/events/$event/communications"
          params={{ org, event: eventId }}
          className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={16} />
          Communications
        </Link>
        <Text variant="title">New email</Text>
      </Stack>

      {composeData === undefined ? (
        <Skeleton className="h-96 w-full" />
      ) : composeData === null ? (
        <Text variant="muted">Event not found.</Text>
      ) : (
        <div className="max-w-2xl">
          <ComposeForm
            eventId={eventId}
            orgSlug={org}
            variables={composeData.variables}
            recipientCount={composeData.recipientCount}
          />
        </div>
      )}
    </Stack>
  );
}
