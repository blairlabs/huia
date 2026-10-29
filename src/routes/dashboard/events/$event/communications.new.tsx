import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { ComposeForm } from "@/components/dashboard/communications/compose-form";
import { CommunicationComposeSkeleton } from "@/components/dashboard/skeletons/communications-skeleton";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/events/$event/communications/new")({
  component: NewEmail,
});

function NewEmail() {
  const { eventId } = useEvent();
  const { isAdmin } = useOrg();

  const { data: composeData } = useQuery(convexQuery(api.communications.composeData, { eventId }));

  if (composeData === undefined) return <CommunicationComposeSkeleton />;

  return (
    <Stack gap={6}>
      <Text variant="title">New email</Text>

      {composeData === null ? (
        <Text variant="muted">Event not found.</Text>
      ) : !isAdmin ? (
        <Text variant="muted">Only admins can send emails.</Text>
      ) : !composeData.canSend ? (
        <Text variant="muted">Publish the event before emailing participants.</Text>
      ) : (
        <ComposeForm
          eventId={eventId}
          variables={composeData.variables}
          recipientCount={composeData.recipientCount}
        />
      )}
    </Stack>
  );
}
