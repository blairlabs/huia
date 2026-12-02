import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { env } from "@/lib/env";

export async function fetchEventFeed(now: number) {
  return await new ConvexHttpClient(env.VITE_CONVEX_URL).query(api.organizations.getEventFeed, {
    now,
  });
}
