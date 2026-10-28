/// <reference types="node" />
// Refunds (v1), as Lectern uses them: a full refund of the PaymentIntent behind
// a Checkout Session whose Event filled up before payment finished. Honours the
// Idempotency-Key header, so a retried refund returns the first result.
import {
  header,
  json,
  nowSeconds,
  randomId,
  stripeError,
  str,
  type EmulatorRequest,
  type Reply,
  type Route,
} from "./http.ts";
import { save, state, withIdempotency, type StoredRefund } from "./store.ts";

const invalid = (message: string, param?: string) =>
  stripeError("v1", 400, { message, param, code: param ? "parameter_invalid" : undefined });

function createRefund(req: EmulatorRequest): Reply {
  const paymentIntent = str(req.body, "payment_intent");

  if (!paymentIntent) {
    return invalid("Missing required param: payment_intent.", "payment_intent");
  }

  const session = Object.values(state.checkoutSessions).find(
    (stored) => stored.session.payment_intent === paymentIntent,
  );

  if (!session) {
    return stripeError("v1", 404, {
      code: "resource_missing",
      param: "payment_intent",
      message: `No such payment_intent: '${paymentIntent}'`,
    });
  }

  const requested = str(req.body, "amount");
  const amount = requested === undefined ? session.session.amount_total : Number(requested);

  if (!Number.isInteger(amount) || amount <= 0 || amount > session.session.amount_total) {
    return invalid("Refund amount must be between 1 and the captured amount.", "amount");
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

export const refundRoutes: Route[] = [
  {
    method: "POST",
    pattern: /^\/v1\/refunds$/,
    handler: (req) => withIdempotency(header(req, "Idempotency-Key"), () => createRefund(req)),
  },
  {
    method: "GET",
    pattern: /^\/v1\/refunds\/([^/]+)$/,
    handler: (_req, [id]) => retrieveRefund(id),
  },
];

// The refund status follow-up reads a refund it created; a refund the emulator
// never stored does not exist.
function retrieveRefund(id: string): Reply {
  const refund = state.refunds[id];

  if (!refund) {
    return stripeError("v1", 404, {
      code: "resource_missing",
      param: "refund",
      message: `No such refund: '${id}'`,
    });
  }

  return json(refund);
}
