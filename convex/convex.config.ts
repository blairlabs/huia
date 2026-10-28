import { defineApp } from "convex/server";
import { v } from "convex/values";
import resend from "@convex-dev/resend/convex.config.js";

const app = defineApp({
  // Every variable here is optional: each has a working local-mode or
  // free-tier fallback, so a deployment without it still runs. Declaring them
  // gives `env` from `_generated/server` their names and types.
  env: {
    // Local development (`pnpm dev` sets LOCAL_AUTH_ISSUER beside its issuer).
    LOCAL_AUTH_ISSUER: v.optional(v.string()),
    // Authentik (`pnpm dev:real` and cloud deployments).
    AUTHENTIK_ISSUER: v.optional(v.string()),
    AUTHENTIK_CLIENT_ID: v.optional(v.string()),
    // Stripe. The in-repo emulator sets the first three on a local backend.
    STRIPE_SECRET_KEY: v.optional(v.string()),
    STRIPE_WEBHOOK_SECRET: v.optional(v.string()),
    STRIPE_API_BASE_URL: v.optional(v.string()),
    // The app's public origin, used in links.
    APP_URL: v.optional(v.string()),
    // Resend. Without a key a local backend writes to the dev outbox.
    RESEND_API_KEY: v.optional(v.string()),
    EMAIL_FROM: v.optional(v.string()),
  },
});

app.use(resend);

export default app;
