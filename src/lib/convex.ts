import { ConvexReactClient } from "convex/react";
import { env } from "./env";

/** Single shared Convex client for the browser session. */
export const convex = new ConvexReactClient(env.VITE_CONVEX_URL);
