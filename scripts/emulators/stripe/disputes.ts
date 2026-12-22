import { Effect } from "effect";
import { disputeStatusSchema } from "../../../shared/payment-disputes.ts";
import { json, route, stripeError } from "./http.ts";
import { state, save } from "./store.ts";
import type { StoredDispute } from "./store.ts";
import { CheckoutWebhooks } from "./webhooks.ts";

/** Routes for retrieving emulated Payment disputes and triggering dispute status transitions with webhook delivery. */
export const disputeRoutes = [
  route("GET", "/v1/disputes/:id(.+)", (_req, { id = "" }) =>
    Effect.sync(() =>
      state.disputes[id]
        ? json(state.disputes[id])
        : stripeError("v1", 404, { message: "Dispute not found", code: "resource_missing" }),
    ),
  ),
  ...disputeStatusSchema.options.map((status) =>
    route(
      "POST",
      `/checkout/:id(.+)/dispute/${status}`,
      Effect.fnUntraced(function* (_req, { id: sessionId = "" }) {
        const webhooks = yield* CheckoutWebhooks;
        const session = state.checkoutSessions[sessionId]?.session;

        if (!session?.payment_intent)
          return stripeError("v1", 400, { message: "Pay the Checkout before disputing it" });
        const id = `dp_${session.payment_intent}`;

        const existed = Boolean(state.disputes[id]);

        const dispute: StoredDispute = {
          id,
          object: "dispute" as const,
          payment_intent: session.payment_intent,
          charge: `ch_${session.payment_intent}`,
          amount: session.amount_total,
          status,
        };

        state.disputes[id] = dispute;
        save();
        let type = "charge.dispute.updated";

        if (!existed) type = "charge.dispute.created";

        if (status === "won" || status === "lost") type = "charge.dispute.closed";
        yield* webhooks.deliver(type, dispute);

        return json(dispute);
      }),
    ),
  ),
];
