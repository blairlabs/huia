import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  clientPrefix: "VITE_",
  client: {
    VITE_CONVEX_URL: z.url(),
    VITE_APP_URL: z.url(),
    VITE_AUTHENTIK_ISSUER: z.url().optional(),
    VITE_AUTHENTIK_CLIENT_ID: z.string().min(1).optional(),
    VITE_LOCAL_AUTH_ISSUER: z.url().optional(),
    VITE_SENTRY_DSN: z.url().optional(),
    VITE_SENTRY_RELEASE: z.string().min(1).optional(),
  },
  runtimeEnv: import.meta.env,
  emptyStringAsUndefined: true,
});
