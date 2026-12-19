import { defineApp } from "convex/server";
import { v } from "convex/values";
import betterAuth from "@/convex/betterAuth/convex.config";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import resend from "@convex-dev/resend/convex.config.js";

/** Convex app definition mounting Better Auth, Resend, and rate limiter components and declaring environment variables. */
const app = defineApp({
  env: {
    BETTER_AUTH_SECRET: v.optional(v.string()),
    AUTH_PROXY_SECRET: v.optional(v.string()),
    JWKS: v.optional(v.string()),
    OIDC_ISSUER: v.optional(v.string()),
    OIDC_CLIENT_ID: v.optional(v.string()),
    OIDC_CLIENT_SECRET: v.optional(v.string()),
    OIDC_NAME: v.optional(v.string()),
    AUTHENTIK_ISSUER: v.optional(v.string()),
    AUTHENTIK_CLIENT_ID: v.optional(v.string()),
    LOCAL_AUTH_ISSUER: v.optional(v.string()),
    STRIPE_SECRET_KEY: v.optional(v.string()),
    STRIPE_WEBHOOK_SECRET: v.optional(v.string()),
    STRIPE_WEBHOOK_ID: v.optional(v.string()),
    STRIPE_API_BASE_URL: v.optional(v.string()),
    APP_URL: v.optional(v.string()),
    MCP_DCR: v.optional(v.string()),
    MCP_CIMD: v.optional(v.string()),
    RESEND_API_KEY: v.optional(v.string()),
    RESEND_WEBHOOK_SECRET: v.optional(v.string()),
    EMAIL_FROM: v.optional(v.string()),
  },
});

app.use(betterAuth);

app.use(resend);

app.use(rateLimiter);

export default app;
