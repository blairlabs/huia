import { convexQuery } from "@convex-dev/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { api } from "@/convex/_generated/api";
import { RouteErrorScreen } from "@/components/route-error";
import { CampaignPage } from "@/features/communications/campaign-page";
import { eventByIdQuery } from "@/lib/convex-queries";
import { orgPageQuery } from "@/features/organization/queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";

/** Dashboard route displaying a single Campaign's status, content, and delivery details for an Event. */
export const Route = createFileRoute("/dashboard/events/$event/communications/$campaignId")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        const eventId = asId<"events">(args.params.event);
        const campaignId = asId<"emailCampaigns">(args.params.campaignId);

        await Promise.all([
          query(orgPageQuery),
          query(eventByIdQuery(eventId)),
          query(convexQuery(api.communications.campaigns.getCampaign, { eventId, campaignId })),
          query(
            convexQuery(api.communications.campaigns.getCampaignBreadcrumb, {
              eventId,
              campaignId,
            }),
          ),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
  component: CampaignRoute,
});

function CampaignRoute() {
  const { event, campaignId } = Route.useParams();

  return <CampaignPage event={event} campaignId={campaignId} />;
}
