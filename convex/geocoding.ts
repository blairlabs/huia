import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalQuery } from "./_generated/server";
import { requireAdmin, requireOrganization } from "./lib/auth";
import {
  assertCoordinates,
  buildPlaceReverseUrl,
  buildPlaceSearchUrl,
  normalisePlaceQuery,
  parsePlaceResults,
  type PlaceResult,
} from "./lib/geo";

// Photon asks clients to identify themselves, and asks for quick requests to be
// abandoned rather than retried in a tight loop.
const USER_AGENT = "Lectern/1.0 (event location search)";
const REQUEST_TIMEOUT_MS = 8_000;
const UNAVAILABLE_MESSAGE = "Location search is unavailable right now";

/** Place search is admin-only; the actions below run this before any request. */
export const assertAdmin = internalQuery({
  args: {},
  handler: async (ctx) => {
    const org = await requireOrganization(ctx);
    await requireAdmin(ctx, org._id);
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

// The internalQuery above is the access control; the rule only recognises an
// inline authorize call.
// eslint-disable-next-line @convex-dev/require-access-control -- authorisation runs in internal.geocoding.assertAdmin.
export const search = action({
  args: {
    query: v.string(),
    bias: v.optional(v.object({ latitude: v.number(), longitude: v.number() })),
  },
  handler: async (ctx, args): Promise<PlaceResult[]> => {
    await ctx.runQuery(internal.geocoding.assertAdmin, {});

    const query = normalisePlaceQuery(args.query);
    const body = await fetchPhoton(buildPlaceSearchUrl(query, args.bias));

    return parsePlaceResults(body);
  },
});

// The internalQuery above is the access control; the rule only recognises an
// inline authorize call.
// eslint-disable-next-line @convex-dev/require-access-control -- authorisation runs in internal.geocoding.assertAdmin.
export const reverse = action({
  args: { latitude: v.number(), longitude: v.number() },
  handler: async (ctx, args): Promise<PlaceResult | null> => {
    await ctx.runQuery(internal.geocoding.assertAdmin, {});
    assertCoordinates(args.latitude, args.longitude);

    const body = await fetchPhoton(buildPlaceReverseUrl(args));

    return parsePlaceResults(body)[0] ?? null;
  },
});
