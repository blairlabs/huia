import { ConvexError, v } from "convex/values";
import { memberAction } from "@/convex/lib/functions";
import {
  buildPlaceSearchUrl,
  normalisePlaceQuery,
  parsePlaceResults,
  type PlaceResult,
} from "@/convex/lib/geo";

const USER_AGENT = "Huia/1.0 (event location search; https://huia.app)";
const REQUEST_TIMEOUT_MS = 8_000;
const UNAVAILABLE_MESSAGE = "Location search is unavailable right now";

async function fetchPhoton(url: string): Promise<string> {
  let response: Response;

  try {
    response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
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

export const search = memberAction({
  permission: "events:manage",
  args: { query: v.string() },
  handler: async (_ctx, args): Promise<PlaceResult[]> => {
    const query = normalisePlaceQuery(args.query);
    const body = await fetchPhoton(buildPlaceSearchUrl(query));

    return parsePlaceResults(body);
  },
});
