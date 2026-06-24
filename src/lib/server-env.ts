import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

/**
 * Server-only secrets for TanStack Start server functions. Imported exclusively
 * from server code so these values are never bundled into the client.
 */
export const serverEnv = createEnv({
  server: {
    WORKOS_API_KEY: z.string().min(1),
    WORKOS_CLIENT_ID: z.string().min(1),
    /** WorkOS Invitation API uses this to send invite emails. */
    WORKOS_REDIRECT_URI: z.string().url(),
  },
  runtimeEnv: process.env,
  emptyStringAsUndefined: true,
});
