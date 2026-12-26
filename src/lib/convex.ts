import { ConvexReactClient } from "convex/react";
import { env } from "@/lib/env";

/**
 * Shared `ConvexReactClient` instance connected to `VITE_CONVEX_URL`. It keeps the first Convex token
 * it authenticates with until shortly before that token expires, rather than fetching a second one
 * as soon as Convex accepts the first.
 */
export const convex = new ConvexReactClient(env.VITE_CONVEX_URL, { initialAuthTokenReuse: true });
