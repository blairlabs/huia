import { ConvexError, v } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { action, internalQuery } from "@/convex/_generated/server";
import { requireAdminOrganization } from "@/convex/lib/auth";
import {
  buildPlaceSearchUrl,
  normalisePlaceQuery,
  parsePlaceResults,
  type PlaceResult,
} from "@/convex/lib/geo";

const USER_AGENT = "Huia/1.0 (event location search; https://huia.app)";
const REQUEST_TIMEOUT_MS = 8_000;
const UNAVAILABLE_MESSAGE = "Location search is unavailable right now";

export const assertAdmin = internalQuery({
  args: {},
  handler: async (ctx) => {
    await requireAdminOrganization(ctx);
  },
});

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

// eslint-disable-next-line @convex-dev/require-access-control -- authorisation runs in internal.geocoding.assertAdmin.
export const search = action({
  args: { query: v.string() },
  handler: async (ctx, args): Promise<PlaceResult[]> => {
    await ctx.runQuery(internal.geocoding.assertAdmin, {});

    const query = normalisePlaceQuery(args.query);
    const body = await fetchPhoton(buildPlaceSearchUrl(query));

    return parsePlaceResults(body);
  },
});
