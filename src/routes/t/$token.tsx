import { createFileRoute } from "@tanstack/react-router";
import { TicketPage } from "@/features/tickets/ticket-page";

export const Route = createFileRoute("/t/$token")({ component: TicketRoute });

function TicketRoute() {
  const { token } = Route.useParams();

  return <TicketPage token={token} />;
}
