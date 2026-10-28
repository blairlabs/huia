import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  clientPrefix: "VITE_",
  client: {
    // Written to .env.local by `convex dev`.
    VITE_CONVEX_URL: z.url(),
    VITE_WORKOS_CLIENT_ID: z.string().min(1),
    // Set by `pnpm dev` against a local backend: the WorkOS Emulate origin.
    VITE_WORKOS_EMULATOR_URL: z.url().optional(),
    // Set by `pnpm dev` for the port it picked; required in deployed builds.
    VITE_APP_URL: z.url().optional(),
  },
  runtimeEnv: import.meta.env,
  emptyStringAsUndefined: true,
});

/** The app's origin, without a trailing slash. */
export const appUrl = (
  env.VITE_APP_URL ?? (typeof window === "undefined" ? "" : window.location.origin)
).replace(/\/$/, "");
