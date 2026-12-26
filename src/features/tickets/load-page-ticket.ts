import type { QueryClient } from "@tanstack/react-query";
import { notFound } from "@tanstack/react-router";
import { isbot } from "isbot";
import { startPageRollingQr } from "@/features/tickets/page-rolling-qr";
import { ticketByAccessTokenQuery } from "@/features/tickets/queries";
import type { PageRollingQr } from "@/features/tickets/use-page-rolling-qr";

/**
 * Loads the Ticket of a page being rendered and starts its first Rolling QR code, without waiting for
 * that code.
 *
 * A bot, such as a chat app fetching a link preview, gets neither, so its page has no name, email or
 * code in it. This only sends less to bots that say what they are: a user agent can be faked, and the
 * link still opens the Ticket for anyone who has it.
 *
 * @throws TanStack Router's not-found when `accessToken` opens no Ticket, or the query's own rejection.
 */
export async function loadPageTicket(
  queryClient: QueryClient,
  accessToken: string,
  userAgent: string | undefined,
): Promise<{ pageQr: PageRollingQr }> {
  if (isbot(userAgent)) return { pageQr: undefined };

  const pageQr = startPageRollingQr(accessToken);

  const ticket = await queryClient.query({
    ...ticketByAccessTokenQuery(accessToken),
    staleTime: "static",
  });

  if (ticket === null) throw notFound();

  return { pageQr };
}
