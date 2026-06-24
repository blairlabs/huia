import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

/**
 * Client / build-time environment variables (Vite `VITE_`-prefixed).
 *
 * Convex backend secrets (WorkOS API key, Resend key, webhook secret) live on
 * the Convex deployment and are read via `process.env` inside Convex functions.
 * Server-only secrets for TanStack Start server functions are read through
 * {@link serverEnv}, never bundled into the client.
 */
export const env = createEnv({
  clientPrefix: "VITE_",
  client: {
    VITE_CONVEX_URL: z.string().url(),
    VITE_WORKOS_CLIENT_ID: z.string().min(1),
    /** Absolute base URL of the app, e.g. https://events.example.com */
    VITE_APP_URL: z.string().url(),
  },
  runtimeEnv: import.meta.env,
  emptyStringAsUndefined: true,
});
