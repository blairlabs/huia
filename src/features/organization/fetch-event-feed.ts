import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { env } from "@/lib/env";

/** Fetches the public Event feed snapshot using the given timestamp to resolve the Organisation's today, returning null when no Organisation exists. */
export async function fetchEventFeed(now: number) {
  return await new ConvexHttpClient(env.VITE_CONVEX_URL).query(api.organizations.getEventFeed, {
    now,
  });
}
