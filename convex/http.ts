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

// RFC 8058 one-click unsubscribe target of the List-Unsubscribe header on
// campaign emails. Mail clients POST here without user interaction beyond the
// click, so it unsubscribes immediately. The token is the capability.
http.route({
  path: "/unsubscribe/one-click",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const token = new URL(request.url).searchParams.get("token");
    if (!token) return new Response(null, { status: 400 });
    const ok = await ctx.runMutation(internal.unsubscribe.unsubscribeOneClick, { token });
    return new Response(null, { status: ok ? 200 : 404 });
  }),
});

// Opening the one-click URL directly (GET) must not change anything; send the
// participant to the confirm page instead.
http.route({
  path: "/unsubscribe/one-click",
  method: "GET",
  handler: httpAction(async (_ctx, request) => {
    const token = new URL(request.url).searchParams.get("token");
    const appUrl = process.env.APP_URL;
    if (!token || !appUrl) return new Response(null, { status: 400 });
    const location = new URL(`/unsubscribe/${encodeURIComponent(token)}`, appUrl).toString();
    return new Response(null, { status: 302, headers: { Location: location } });
  }),
});

export default http;
