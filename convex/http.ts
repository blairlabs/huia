import { httpRouter } from "convex/server";
import { httpAction } from "@/convex/_generated/server";
import { internal } from "@/convex/_generated/api";
import { userFacingErrorMessage } from "@/convex/lib/zodMutations";
import { handleResendEventWebhook } from "@/convex/lib/resend";

const http = httpRouter();

http.route({
  path: "/webhooks/stripe",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const payload = await request.text();
    const signature = request.headers.get("stripe-signature") ?? "";

    try {
      const ok = await ctx.runAction(internal.checkouts.stripeWebhook.handleWebhook, {
        payload,
        signature,
      });

      return new Response(null, { status: ok ? 200 : 400 });
    } catch (error) {
      console.error("Stripe webhook could not apply", error);

      return new Response(
        userFacingErrorMessage(
          error,
          "Stripe webhook could not be applied. Retry delivery; see server logs for details.",
        ),
        { status: 500 },
      );
    }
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
