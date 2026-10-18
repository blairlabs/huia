import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { ComposeForm } from "@/components/dashboard/communications/compose-form";
import { CommunicationComposeSkeleton } from "@/components/dashboard/skeletons";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/events/$event/communications/new")({
  component: NewEmail,
});

function NewEmail() {
  const { eventId } = useEvent();
  const { org } = Route.useParams();
  const { role, isOwner } = useOrg();
  const composeData = useQuery(api.communications.composeData, { eventId });

  if (composeData === undefined || role === undefined) return <CommunicationComposeSkeleton />;

  return (
    <Stack gap={6}>
      <Text variant="title">New email</Text>

      {composeData === null ? (
        <Text variant="muted">Event not found.</Text>
      ) : !isOwner ? (
        <Text variant="muted">Only organisation owners can send emails.</Text>
      ) : !composeData.canSend ? (
        <Text variant="muted">Publish the event before emailing participants.</Text>
      ) : (
        <ComposeForm
          eventId={eventId}
          orgSlug={org}
          variables={composeData.variables}
          recipientCount={composeData.recipientCount}
        />
      )}
    </Stack>
  );
}
