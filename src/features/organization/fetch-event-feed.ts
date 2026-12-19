import { Effect } from "effect";
import { api } from "@/convex/_generated/api";
import { ConvexPublicClient } from "@/lib/convex-public-client";

/**
 * Fetches the public Event feed snapshot using the given timestamp to resolve the Organisation's today.
 *
 * @returns The feed, `null` when no Organisation exists, or fails with `ConvexQueryError` when Convex cannot serve it.
 */
export function fetchEventFeed(now: number) {
  return Effect.gen(function* () {
    const convex = yield* ConvexPublicClient;

    return yield* convex.query(api.organizations.getEventFeed, { now });
  });
}
