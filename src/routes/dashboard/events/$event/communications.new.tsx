import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { ComposeForm } from "@/features/communications/compose-form";
import { CommunicationComposeSkeleton } from "@/features/communications/communications-skeleton";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/events/$event/communications/new")({
  component: NewEmail,
});

function NewEmail() {
  const { eventId } = useEvent();

  const { data: composeData } = useQuery(
    convexQuery(api.communications.campaigns.composeData, { eventId }),
  );

  if (composeData === undefined) return <CommunicationComposeSkeleton />;

  return (
    <Stack gap={6}>
      <Text variant="title">New email</Text>
      <NewEmailBody eventId={eventId} composeData={composeData} />
    </Stack>
  );
}

function NewEmailBody({
  eventId,
  composeData,
}: {
  eventId: Id<"events">;
  composeData: FunctionReturnType<typeof api.communications.campaigns.composeData>;
}) {
  const { isAdmin } = useOrg();

  if (composeData === null) return <Text variant="muted">Event not found.</Text>;

  if (!isAdmin) return <Text variant="muted">Only admins can send emails.</Text>;

  if (!composeData.canSend) {
    return <Text variant="muted">Publish the event before emailing participants.</Text>;
  }

  return (
    <ComposeForm
      eventId={eventId}
      variables={composeData.variables}
      recipientCount={composeData.recipientCount}
    />
  );
}
