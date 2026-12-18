import { ConvexError, v } from "convex/values";
import { memberAction } from "@/convex/lib/functions";
import {
  buildPlaceSearchUrl,
  normalisePlaceQuery,
  parsePlaceResults,
  rankPlacesByCountry,
  type PlaceResult,
} from "@/convex/lib/geo";
import { OUTBOUND_USER_AGENT } from "@/convex/lib/outboundUserAgent";
import { orgCountry } from "@/shared/phone";

const REQUEST_TIMEOUT_MS = 8_000;
const UNAVAILABLE_MESSAGE = "Location search is unavailable right now";

async function fetchPhoton(url: string): Promise<string> {
  let response: Response;

  try {
    response = await fetch(url, {
      headers: { "User-Agent": OUTBOUND_USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ConvexError(UNAVAILABLE_MESSAGE);
  }

  if (!response.ok) throw new ConvexError(UNAVAILABLE_MESSAGE);

  try {
    return await response.text();
  } catch {
    throw new ConvexError(UNAVAILABLE_MESSAGE);
  }
}

/** Searches Photon for Location matches for a member with `events:manage` permission and ranks places in the Organisation's Country first. */
export const search = memberAction({
  permission: "events:manage",
  args: { query: v.string() },
  handler: async (ctx, args): Promise<PlaceResult[]> => {
    const query = normalisePlaceQuery(args.query);
    const body = await fetchPhoton(buildPlaceSearchUrl(query));

    return rankPlacesByCountry(parsePlaceResults(body), orgCountry(ctx.org));
  },
});
