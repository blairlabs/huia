import { ConvexError, v } from "convex/values";
import { Effect, Result } from "effect";
import { memberAction } from "@/convex/lib/functions";
import { normalisePlaceQuery, rankPlacesByCountry } from "@/convex/lib/geo";
import type { PlaceQueryError, PlaceResult } from "@/convex/lib/geo";
import { PlaceSearch, placeSearchLayer } from "@/convex/lib/placeSearch";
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

    return await Effect.runPromise(
      PlaceSearch.pipe(
        Effect.flatMap((places) => places.search(query.success)),
        Effect.map((candidates) => rankPlacesByCountry(candidates, orgCountry(ctx.org))),
        Effect.provide(placeSearchLayer),
        Effect.catchTags({
          PhotonRequestError: (error) => {
            console.error("Location search failed", {
              errorTag: error._tag,
              operation: error.operation,
              reason: error.reason,
              status: error.status,
            });

            return Effect.fail(new ConvexError(UNAVAILABLE_MESSAGE));
          },
          PhotonResponseError: (error) => {
            console.error("Location search failed", {
              errorTag: error._tag,
              operation: error.operation,
              reason: error.reason,
            });

            return Effect.fail(new ConvexError(UNAVAILABLE_MESSAGE));
          },
        }),
      ),
    );
  },
});
