import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";
import { readPublicEnv } from "@/lib/runtime-env";

/** Validated public client environment variables read from runtime and Vite env sources, treating empty strings as undefined. */
export const env = createEnv({
  clientPrefix: "VITE_",
  client: {
    VITE_CONVEX_URL: z.url(),
    VITE_APP_URL: z.url(),
    VITE_SENTRY_DSN: z.url().optional(),
    VITE_SENTRY_RELEASE: z.string().min(1).optional(),
  },
  runtimeEnv: readPublicEnv(),
  emptyStringAsUndefined: true,
});
