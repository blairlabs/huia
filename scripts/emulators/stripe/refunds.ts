import { Effect } from "effect";
import { invalid, json, nowSeconds, obj, randomId, route, stripeError, str } from "./http.ts";
import type { EmulatorRequest, Reply } from "./http.ts";
import { save, state, withIdempotency } from "./store.ts";
import type { StoredRefund } from "./store.ts";
import { CheckoutWebhooks } from "./webhooks.ts";

function refundsOf(paymentIntent: string | undefined): StoredRefund[] {
  return Object.values(state.refunds).filter((refund) => refund.payment_intent === paymentIntent);
}

function createRefund(req: EmulatorRequest): Reply {
  const paymentIntent = str(req.body, "payment_intent");

  if (!paymentIntent) {
    return invalid("Missing required param: payment_intent.", "payment_intent");
  }

  const session = Object.values(state.checkoutSessions).find(
    (stored) => stored.session.payment_intent === paymentIntent,
  );

  if (!session) {
    return stripeError(404, {
      code: "resource_missing",
      param: "payment_intent",
      message: `No such payment_intent: '${paymentIntent}'`,
    });
  }

  const remaining = refundsOf(paymentIntent).reduce(
    (left, refund) => left - refund.amount,
    session.session.amount_total,
  );

  if (remaining <= 0) {
    return stripeError(400, {
      code: "charge_already_refunded",
      message: "The payment has already been refunded.",
    });
  }

  const requested = str(req.body, "amount");
  const amount = requested === undefined ? remaining : Number(requested);

  if (!Number.isInteger(amount) || amount <= 0 || amount > remaining) {
    return invalid("Refund amount must be between 1 and the amount not yet refunded.", "amount");
  }

  const refund: StoredRefund = {
    id: randomId("re", 24),
    object: "refund",
    amount,
    created: nowSeconds(),
    currency: session.session.currency,
    payment_intent: paymentIntent,
    status: "succeeded",
  };

  state.refunds[refund.id] = refund;
  save();

  return json(refund);
}

/** Routes for creating, listing and retrieving emulated Stripe refunds against paid Checkout Sessions, and for refunding one as Stripe's Dashboard does, with webhook delivery. */
export const refundRoutes = [
  route("POST", "/v1/refunds", (req) =>
    Effect.sync(() => withIdempotency(req.headers["idempotency-key"], () => createRefund(req))),
  ),
  route("GET", "/v1/refunds", (req) =>
    Effect.sync(() =>
      json({
        object: "list",
        data: refundsOf(str(req.query, "payment_intent")),
        has_more: false,
        url: "/v1/refunds",
      }),
    ),
  ),
  route(
    "POST",
    "/checkout/:id(.+)/refund",
    Effect.fnUntraced(function* (req, { id = "" }) {
      const webhooks = yield* CheckoutWebhooks;
      const paymentIntent = state.checkoutSessions[id]?.session.payment_intent;

      if (!paymentIntent)
        return stripeError(400, { message: "Pay the Checkout before refunding it" });

      const reply = createRefund({ ...req, body: { ...req.body, payment_intent: paymentIntent } });

      if (reply.kind === "json" && reply.status === 200)
        yield* webhooks.deliver("refund.created", obj(reply.body));

      return reply;
    }),
  ),
  route("GET", "/v1/refunds/:id(.+)", (_req, { id = "" }) => Effect.sync(() => retrieveRefund(id))),
];

function retrieveRefund(id: string): Reply {
  const refund = state.refunds[id];

  if (!refund) {
    return stripeError(404, {
      code: "resource_missing",
      param: "refund",
      message: `No such refund: '${id}'`,
    });
  }

  return json(refund);
}
