import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import { RouteErrorScreen } from "@/components/route-error";
import { CommunicationsPage } from "@/features/communications/communications-page";
import { eventByIdQuery } from "@/lib/convex-queries";
import { orgPageQuery } from "@/features/organization/queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";

/** Dashboard route listing an Event's recent Campaigns. */
export const Route = createFileRoute("/dashboard/events/$event/communications/")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        const eventId = asId<"events">(args.params.event);

        await Promise.all([
          query(orgPageQuery),
          query(eventByIdQuery(eventId)),
          query(convexQuery(api.communications.campaigns.listForEvent, { eventId })),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: CommunicationsPage,
});
