import { createFileRoute } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import type { QueryClient } from "@tanstack/react-query";
import { TicketPage } from "@/features/tickets/ticket-page";
import { NOINDEX_META } from "@/lib/seo";

/** Loads the Ticket and its first Rolling QR code for the page being rendered. In the browser it does nothing: the page shows its skeleton and loads both itself. */
const loadTicketOnServer = createIsomorphicFn()
  .server(async (queryClient: QueryClient, token: string) => {
    const [{ getRequestHeader }, { loadPageTicket }] = await Promise.all([
      import("@tanstack/react-start/server"),
      import("@/features/tickets/load-page-ticket"),
    ]);

    return await loadPageTicket(queryClient, token, getRequestHeader("user-agent"));
  })
  .client(() => ({ pageQr: undefined }));

/** Private noindex route rendering a Participant's Ticket and Rolling QR code for `/t/$token`. */
export const Route = createFileRoute("/_public/t/$token")({
  staticData: { cover: "tall" },
  loader: async ({ context, params }) =>
    await loadTicketOnServer(context.queryClient, params.token),
  headers: () => ({ "Cache-Control": "private, no-store" }),
  head: () => ({ meta: [NOINDEX_META] }),
  component: TicketRoute,
});

function TicketRoute() {
  const { token } = Route.useParams();
  const { pageQr } = Route.useLoaderData();

  return <TicketPage token={token} pageQr={pageQr} />;
}
