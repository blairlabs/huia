import { createFileRoute } from "@tanstack/react-router";
import { TicketPage } from "@/features/tickets/ticket-page";
import { NOINDEX_META } from "@/lib/seo";

/** Private noindex route rendering a Participant's Ticket and Rolling QR code for `/t/$token`. */
export const Route = createFileRoute("/_public/t/$token")({
  staticData: { cover: "tall" },
  head: () => ({ meta: [NOINDEX_META] }),
  component: TicketRoute,
});

function TicketRoute() {
  const { token } = Route.useParams();

  return <TicketPage token={token} />;
}
