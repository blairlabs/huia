import { createFileRoute } from "@tanstack/react-router";
import { TicketPage } from "@/features/tickets/ticket-page";
import { NOINDEX_META } from "@/lib/seo";

export const Route = createFileRoute("/t/$token")({
  head: () => ({ meta: [NOINDEX_META] }),
  component: TicketRoute,
});

function TicketRoute() {
  const { token } = Route.useParams();

  return <TicketPage token={token} />;
}
