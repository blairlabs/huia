import { createFileRoute } from "@tanstack/react-router";
import { CampaignPage } from "@/features/communications/campaign-page";

export const Route = createFileRoute("/dashboard/events/$event/communications/$campaignId")({
  component: CampaignRoute,
});

function CampaignRoute() {
  const { event, campaignId } = Route.useParams();

  return <CampaignPage event={event} campaignId={campaignId} />;
}
