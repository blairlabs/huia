import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";

const http = httpRouter();

/**
 * WorkOS webhook receiver. Signature verification + dispatch happen in a Node
 * action because the WorkOS SDK relies on the Node crypto runtime.
 */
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

export default http;
