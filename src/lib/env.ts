import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  clientPrefix: "VITE_",
  client: {
    // Written to .env.local by `convex dev`.
    VITE_CONVEX_URL: z.url(),
    // Set by `pnpm dev` for the port it picked; supplied in deployed builds.
    VITE_APP_URL: z.url(),
    // Authentik's provider issuer, including the trailing slash, and its
    // public client id. Required for a real deployment; `pnpm dev` uses the
    // in-repo issuer below instead.
    VITE_AUTHENTIK_ISSUER: z.url().optional(),
    VITE_AUTHENTIK_CLIENT_ID: z.string().min(1).optional(),
    // Set by `pnpm dev` against a local backend: the in-repo issuer's origin.
    // Never honoured in a production build (see lib/oidc.ts).
    VITE_LOCAL_AUTH_ISSUER: z.url().optional(),
  },
  runtimeEnv: import.meta.env,
  emptyStringAsUndefined: true,
});
