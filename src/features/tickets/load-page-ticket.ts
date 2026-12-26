import type { QueryClient } from "@tanstack/react-query";
import { ConvexError } from "convex/values";
import { notFound } from "@tanstack/react-router";
import { isbot } from "isbot";
import { startPageRollingQr } from "@/features/tickets/page-rolling-qr";
import { ticketByAccessTokenQuery } from "@/features/tickets/queries";
import type { PageRollingQr } from "@/features/tickets/use-page-rolling-qr";

/** Treats a link that Convex refuses to look up, such as one longer than any Ticket's, as one that opens no Ticket. */
function refusedAsNoTicket(cause: unknown): null {
  if (cause instanceof ConvexError) return null;

  throw cause;
}

/**
 * Loads the Ticket of a page being rendered and starts its first Rolling QR code, without waiting for
 * that code.
 *
 * A bot, such as a chat app fetching a link preview, gets neither, so its page has no name, email or
 * code in it. This only sends less to bots that say what they are: a user agent can be faked, and the
 * link still opens the Ticket for anyone who has it.
 *
 * A suspended, void or checked-in Ticket shows no code, so its page gets none, even when the Ticket
 * changed after the code was issued.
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

  const ticket = await queryClient
    .query({ ...ticketByAccessTokenQuery(accessToken), staleTime: "static" })
    .catch(refusedAsNoTicket);

  if (ticket === null) throw notFound();

  return { pageQr: ticket.restriction || ticket.checkedInAt !== null ? undefined : pageQr };
}
