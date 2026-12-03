import { httpRouter } from "convex/server";
import { httpAction } from "@/convex/_generated/server";
import { internal } from "@/convex/_generated/api";
import { handleResendEventWebhook } from "@/convex/lib/resend";
import { authComponent, createAuth } from "@/convex/auth";
import {
  JWKS_CACHE_CONTROL,
  JWKS_PATH,
  JWKS_RATE_LIMITED_MESSAGE,
  limitJwksRequest,
} from "@/convex/lib/jwks";
import { handleVerificationCodeRequest } from "@/convex/lib/verificationCodeRequests";
import { MCP_DISCOVERY_PATHS } from "@/shared/mcp";
import { STRIPE_WEBHOOK_PATH } from "@/shared/stripe-webhook";
import { VERIFICATION_CODE_REQUEST_PATH } from "@/shared/verification-code";

const http = httpRouter();

// JWKS skips Better Auth's IP-keyed rate limiter https://github.com/better-auth/better-auth/blob/main/packages/better-auth/src/api/rate-limiter/index.ts
http.route({
  path: JWKS_PATH,
  method: "GET",
  handler: httpAction(async (ctx) => {
    const limit = await limitJwksRequest(ctx);

    if (!limit.ok) {
      return Response.json(
        { message: JWKS_RATE_LIMITED_MESSAGE },
        {
          status: 429,
          headers: {
            "cache-control": "no-store",
            "retry-after": `${Math.max(1, Math.ceil(limit.retryAfter / 1000))}`,
          },
        },
      );
    }

    const keys = await createAuth(ctx).api.getConvexJwks({ asResponse: true });
    const headers = new Headers(keys.headers);

    headers.set("cache-control", JWKS_CACHE_CONTROL);

    return new Response(keys.body, { status: keys.status, headers });
  }),
});

authComponent.registerRoutes(http, createAuth);

for (const path of MCP_DISCOVERY_PATHS) {
  http.route({
    path,
    method: "GET",
    handler: httpAction(async (ctx, request) => {
      if (!(await ctx.runQuery(internal.oauthGrants.assistantsAllowed, {}))) {
        return new Response(null, { status: 404 });
      }

      return await createAuth(ctx).handler(request);
    }),
  });
}

http.route({
  path: STRIPE_WEBHOOK_PATH,
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const payload = await request.text();
    const signature = request.headers.get("stripe-signature") ?? "";

    const ok = await ctx.runAction(internal.checkouts.stripeWebhook.handleWebhook, {
      payload,
      signature,
    });

    return new Response(null, { status: ok ? 200 : 400 });
  }),
});

http.route({
  path: VERIFICATION_CODE_REQUEST_PATH,
  method: "POST",
  handler: httpAction(async (ctx, request) => await handleVerificationCodeRequest(ctx, request)),
});

http.route({
  path: "/webhooks/resend",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    return await handleResendEventWebhook(ctx, request);
  }),
});

export default http;
