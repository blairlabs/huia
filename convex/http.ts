import { httpRouter } from "convex/server";
import { httpAction } from "@/convex/_generated/server";
import { internal } from "@/convex/_generated/api";
import { handleResendEventWebhook } from "@/convex/lib/resend";
import { authComponent, createAuth } from "@/convex/auth";
import { STRIPE_WEBHOOK_PATH } from "@/shared/stripe-webhook";

const http = httpRouter();

authComponent.registerRoutes(http, createAuth);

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
  path: "/webhooks/resend",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    return await handleResendEventWebhook(ctx, request);
  }),
});

export default http;
