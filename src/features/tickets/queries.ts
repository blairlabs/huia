import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";

/** Builds the Convex query for the Ticket that `accessToken` opens. */
export function ticketByAccessTokenQuery(accessToken: string) {
  return convexQuery(api.tickets.getByAccessToken, { accessToken });
}
