import { ConvexReactClient } from "convex/react";
import { env } from "@/lib/env";

/** Shared `ConvexReactClient` instance connected to `VITE_CONVEX_URL`. */
export const convex = new ConvexReactClient(env.VITE_CONVEX_URL);
