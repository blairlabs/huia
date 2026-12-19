import { shouldNeverHappen } from "../../../shared/defects.ts";
import { disputeStatusSchema } from "../../../shared/payment-disputes.ts";
import { json, stripeError } from "./http.ts";
import type { Route } from "./http.ts";
import { state, save } from "./store.ts";
import type { StoredDispute } from "./store.ts";
import { deliverCheckoutEvent } from "./webhooks.ts";

/** HTTP route table for retrieving emulated Payment disputes and triggering dispute status transitions with webhook delivery. */
export const disputeRoutes: Route[] = [
  {
    method: "GET",
    pattern: /^\/v1\/disputes\/([^/]+)$/,
    handler: (_req, [id]) =>
      state.disputes[id]
        ? json(state.disputes[id])
        : stripeError("v1", 404, { message: "Dispute not found", code: "resource_missing" }),
  },
  {
    method: "POST",
    pattern:
      /^\/checkout\/([^/]+)\/dispute\/(needs_response|under_review|appeal_needs_response|appeal_under_review|won|lost)$/,
    handler: async (_req, [sessionId, status]) => {
      const parsedStatus = disputeStatusSchema.safeParse(status);

      if (!parsedStatus.success) {
        return shouldNeverHappen("Dispute route pattern accepted a status the schema rejects");
      }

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
        status: parsedStatus.data,
      };

      state.disputes[id] = dispute;
      save();
      let type = "charge.dispute.updated";

      if (!existed) type = "charge.dispute.created";

      if (status === "won" || status === "lost") type = "charge.dispute.closed";
      await deliverCheckoutEvent(type, dispute);

      return json(dispute);
    },
  },
];
