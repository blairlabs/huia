import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import { RouteErrorScreen } from "@/components/route-error";
import { BadgesPage } from "@/features/badges/badges-page";
import { FIRST_TABLE_PAGE, participantsListQuery } from "@/features/events/event-table-queries";
import { eventByIdQuery, organizationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";

/** Dashboard route for designing an Event's Badge Template and printing Participant Badges. */
export const Route = createFileRoute("/dashboard/events/$event/badges")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        const eventId = asId<"events">(args.params.event);

        await Promise.all([
          query(organizationQuery()),
          query(eventByIdQuery(eventId)),
          query(convexQuery(api.badges.getTemplate, { eventId })),
          query(convexQuery(api.participantFields.listForParticipantTable, { eventId })),
          query(participantsListQuery(eventId, FIRST_TABLE_PAGE)),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: BadgesPage,
});
