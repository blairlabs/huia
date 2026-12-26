import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Stack } from "@/components/layout";
import { PageLoading } from "@/components/page-loading";
import { RouteErrorScreen } from "@/components/route-error";
import { Text } from "@/components/text";
import { ComposeForm } from "@/features/communications/compose-form";
import { eventByIdQuery, organizationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

/** Admin-only dashboard route for composing and sending or scheduling a new Campaign for a non-Draft Event. */
export const Route = createFileRoute("/dashboard/events/$event/communications/new")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        const eventId = asId<"events">(args.params.event);

        await Promise.all([
          query(eventByIdQuery(eventId)),
          query(organizationQuery()),
          query(convexQuery(api.communications.campaigns.composeData, { eventId })),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: NewEmail,
});

function NewEmail() {
  const { eventId } = useEvent();
  const { org } = useOrg();

  const { data: composeData } = useQuery(
    convexQuery(api.communications.campaigns.composeData, { eventId }),
  );

  if (composeData === undefined || org === undefined) {
    return <PageLoading label="Loading email composer" />;
  }

  if (org === null) throw notFound();

  return (
    <Stack gap={6}>
      <Text variant="title">New email</Text>
      <NewEmailBody eventId={eventId} composeData={composeData} timeZone={org.timeZone} />
    </Stack>
  );
}

function NewEmailBody({
  eventId,
  composeData,
  timeZone,
}: {
  eventId: Id<"events">;
  composeData: FunctionReturnType<typeof api.communications.campaigns.composeData>;
  timeZone: string;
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
      timeZone={timeZone}
    />
  );
}
