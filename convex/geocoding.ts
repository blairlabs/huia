import { ConvexError, v } from "convex/values";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Result from "effect/Result";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { memberAction } from "@/convex/lib/functions";
import { normalisePlaceQuery, rankPlacesByCountry } from "@/convex/lib/geo";
import type { PlaceQueryError, PlaceResult } from "@/convex/lib/geo";
import { PlaceSearch } from "@/convex/lib/placeSearch";
import { casesHandled } from "@/shared/defects";
import { PLACE_QUERY_MAX_CHARS } from "@/shared/limits";
import { orgCountry } from "@/shared/phone";
import { PLACE_QUERY_TOO_SHORT_MESSAGE } from "@/shared/place-search";

const UNAVAILABLE_MESSAGE = "Location search is unavailable right now";

function placeQueryRejection(error: PlaceQueryError): ConvexError<string> {
  switch (error.reason) {
    case "TooShort":
      return new ConvexError(PLACE_QUERY_TOO_SHORT_MESSAGE);
    case "TooLong":
      return new ConvexError(`Search is limited to ${PLACE_QUERY_MAX_CHARS} characters`);
    default:
      return casesHandled(error.reason, "Unknown Location search query rejection");
  }
}

/**
 * Searches Photon for Location matches for a member with `events:manage` permission and ranks places in the Organisation's Country first.
 *
 * @throws {ConvexError} When the query is too short or too long, or when Photon is unreachable, times out, fails, or returns a body that is not a feature collection.
 */
export const search = memberAction({
  permission: "events:manage",
  args: { query: v.string() },
  handler: async (ctx, args): Promise<PlaceResult[]> => {
    const query = normalisePlaceQuery(args.query);

    if (Result.isFailure(query)) throw placeQueryRejection(query.failure);

    return await runConvexAction(
      PlaceSearch.pipe(
        Effect.flatMap((places) => places.search(query.success)),
        Effect.map((candidates) => rankPlacesByCountry(candidates, orgCountry(ctx.org))),
      ),
      Match.valueTags({
        PhotonRequestError: () => new ConvexError(UNAVAILABLE_MESSAGE),
        PhotonResponseError: () => new ConvexError(UNAVAILABLE_MESSAGE),
      }),
    );
  },
});
