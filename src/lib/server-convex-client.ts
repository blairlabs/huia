import { ConvexHttpClient } from "convex/browser";
import { env } from "@/lib/env";

/** Creates a client for server renders that does not copy a Convex function's own log lines into the web server's logs, as `ConvexHttpClient` does by default. */
export function quietConvexHttpClient(): ConvexHttpClient {
  return new ConvexHttpClient(env.VITE_CONVEX_URL, { logger: false });
}
