import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { resend } from "./lib/resend";

const http = httpRouter();

http.route({
  path: "/webhooks/workos",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const payload = await request.text();
    const signature = request.headers.get("workos-signature") ?? "";
    const ok = await ctx.runAction(internal.workos.handleWebhook, {
      payload,
      signature,
    });
    return new Response(null, { status: ok ? 200 : 400 });
  }),
});

http.route({
  path: "/webhooks/stripe",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const payload = await request.text();
    const signature = request.headers.get("stripe-signature") ?? "";
    const ok = await ctx.runAction(internal.stripe.handleWebhook, {
      payload,
      signature,
    });
    return new Response(null, { status: ok ? 200 : 400 });
  }),
});

http.route({
  path: "/webhooks/stripe/accounts",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const payload = await request.text();
    const signature = request.headers.get("stripe-signature") ?? "";
    const ok = await ctx.runAction(internal.stripe.handleAccountWebhook, {
      payload,
      signature,
    });
    return new Response(null, { status: ok ? 200 : 400 });
  }),
});

// Resend delivery events (sent, delivered, bounced, complained, failed) for
// every email sent through the Resend component. Verified with
// RESEND_WEBHOOK_SECRET.
http.route({
  path: "/webhooks/resend",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    return await resend.handleResendEventWebhook(ctx, request);
  }),
});

export default http;
