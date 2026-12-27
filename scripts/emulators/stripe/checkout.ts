import { Console, Effect, Predicate } from "effect";
import { shouldNeverHappen } from "../../../shared/defects.ts";
import {
  html,
  invalid,
  json,
  list,
  nowSeconds,
  obj,
  randomId,
  redirect,
  route,
  str,
  stripeError,
} from "./http.ts";
import type { EmulatorRequest, Params, Reply, RouteHandler } from "./http.ts";
import { escapeHtml } from "../../lib/html.ts";
import { formatAmount, page } from "./pages.ts";
import { save, state, withIdempotency } from "./store.ts";
import type { LineItem, StoredCheckoutSession, StoredPaymentIntent } from "./store.ts";
import { CheckoutWebhooks } from "./webhooks.ts";

const MIN_EXPIRY_SECONDS = 30 * 60;
const MAX_EXPIRY_SECONDS = 24 * 60 * 60;

function parseLineItems(body: Params): LineItem[] | Reply {
  const items = list(body.line_items);

  if (items.length === 0) return invalid("Missing required param: line_items.", "line_items");
  const parsed: LineItem[] = [];

  for (const [i, raw] of items.entries()) {
    const item = obj(raw);

    if (str(item, "price")) {
      return invalid(
        "Stripe emulator: only inline price_data line items are implemented. Replace price with inline price_data.",
      );
    }

    const currency = str(item, "price_data", "currency");
    const unitAmount = Number(str(item, "price_data", "unit_amount"));
    const name = str(item, "price_data", "product_data", "name");
    const quantity = Number(str(item, "quantity") ?? "1");

    if (!currency || !name || !Number.isInteger(unitAmount) || unitAmount < 0) {
      return invalid(
        "line_items need price_data with currency, unit_amount, and product_data[name].",
        `line_items[${i}][price_data]`,
      );
    }

    parsed.push({ name, currency: currency.toLowerCase(), unitAmount, quantity });
  }

  return parsed;
}

function createSession(req: EmulatorRequest): Reply {
  const { body } = req;

  if (str(body, "mode") !== "payment") {
    return invalid(
      "Stripe emulator: only mode=payment is implemented. Send mode=payment, or add that mode in scripts/emulators/stripe/checkout.ts.",
      "mode",
    );
  }

  const successUrl = str(body, "success_url");

  if (!successUrl) return invalid("Missing required param: success_url.", "success_url");
  const lineItems = parseLineItems(body);

  if (!Array.isArray(lineItems)) return lineItems;

  const [firstItem] = lineItems;

  if (!firstItem) return shouldNeverHappen("Expected at least one parsed line item");

  const created = nowSeconds();
  const expiresAt = Number(str(body, "expires_at") ?? created + MAX_EXPIRY_SECONDS);

  if (
    !Number.isInteger(expiresAt) ||
    expiresAt < created + MIN_EXPIRY_SECONDS ||
    expiresAt > created + MAX_EXPIRY_SECONDS
  ) {
    return invalid(
      "The `expires_at` timestamp must be between 30 minutes and 24 hours from Checkout Session creation.",
      "expires_at",
    );
  }

  const amount = lineItems.reduce((sum, item) => sum + item.unitAmount * item.quantity, 0);
  const id = randomId("cs_test", 58);

  const stored: StoredCheckoutSession = {
    lineItems,
    session: {
      id,
      object: "checkout.session",
      amount_subtotal: amount,
      amount_total: amount,
      cancel_url: str(body, "cancel_url") ?? null,
      client_reference_id: str(body, "client_reference_id") ?? null,
      created,
      currency: firstItem.currency,
      customer_details: null,
      customer_email: str(body, "customer_email") ?? null,
      expires_at: expiresAt,
      livemode: false,
      metadata: Object.fromEntries(
        Object.entries(obj(body.metadata)).map(([key, value]) => [
          key,
          Predicate.isString(value) ? value : JSON.stringify(value),
        ]),
      ),
      mode: "payment",
      payment_intent: null,
      payment_status: "unpaid",
      status: "open",
      success_url: successUrl,
      url: `${req.origin}/checkout/${id}`,
    },
  };

  state.checkoutSessions[id] = stored;
  save();

  return json(stored.session);
}

function retrieveSession(id: string): Reply {
  const stored = state.checkoutSessions[id];

  if (stored) return json(stored.session);

  return stripeError("v1", 404, {
    code: "resource_missing",
    param: "session",
    message: `No such checkout.session: '${id}'`,
  });
}

const expireSession = Effect.fnUntraced(function* (id: string) {
  const stored = state.checkoutSessions[id];

  if (!stored) return retrieveSession(id);

  if (stored.session.status !== "open") {
    return invalid(
      `Only Checkout Sessions with a status in ["open"] can be expired. This Checkout Session has a status of ${stored.session.status}.`,
    );
  }

  yield* expire(stored);

  return json(stored.session);
});

/** The succeeded PaymentIntent `id` that pays `session`, with a new charge whose receipt is served from `origin`. */
function succeededPaymentIntent(
  id: string,
  session: StoredCheckoutSession["session"],
  origin: string,
): StoredPaymentIntent {
  const chargeId = randomId("ch", 24);

  return {
    id,
    object: "payment_intent",
    amount: session.amount_total,
    currency: session.currency,
    status: "succeeded",
    latest_charge: {
      id: chargeId,
      object: "charge",
      amount: session.amount_total,
      currency: session.currency,
      payment_intent: id,
      receipt_url: `${origin}/receipts/${chargeId}`,
      status: "succeeded",
    },
  };
}

const expire = Effect.fnUntraced(function* (stored: StoredCheckoutSession) {
  const webhooks = yield* CheckoutWebhooks;
  stored.session.status = "expired";
  stored.session.url = null;
  save();
  yield* Console.log(`checkout ${stored.session.id} expired`);
  yield* webhooks.deliver("checkout.session.expired", stored.session);
});

/** Expires all open Checkout Sessions whose `expires_at` timestamp is at or before the current second and delivers `checkout.session.expired` webhooks. */
export const expireDueSessions = Effect.fn("expireDueSessions")(function* () {
  const now = nowSeconds();

  for (const stored of Object.values(state.checkoutSessions)) {
    if (stored.session.status === "open" && stored.session.expires_at <= now) yield* expire(stored);
  }
});

const pay = Effect.fnUntraced(function* (
  stored: StoredCheckoutSession,
  deliverWebhook: boolean,
  origin: string,
) {
  const webhooks = yield* CheckoutWebhooks;
  const { session } = stored;
  const paymentIntentId = randomId("pi", 24);

  session.status = "complete";
  session.payment_status = "paid";
  session.payment_intent = paymentIntentId;
  session.customer_details = { email: session.customer_email, name: null };
  session.url = null;
  state.paymentIntents[paymentIntentId] = succeededPaymentIntent(paymentIntentId, session, origin);
  save();
  yield* Console.log(`checkout ${session.id} paid`);

  if (deliverWebhook) yield* webhooks.deliver("checkout.session.completed", session);
});

function successRedirect(stored: StoredCheckoutSession): Reply {
  return redirect(
    stored.session.success_url.replaceAll("{CHECKOUT_SESSION_ID}", stored.session.id),
  );
}

function expiredPage(stored: StoredCheckoutSession): Reply {
  const back = stored.session.cancel_url;

  return html(
    page(
      "Checkout expired",
      `<h1>This checkout session has expired</h1>
      <p class="muted">The session timed out before payment, so nothing was charged.</p>
      ${back ? `<div class="actions"><a class="button" href="${escapeHtml(back)}">Return to the site</a></div>` : ""}`,
    ),
  );
}

function checkoutPage(stored: StoredCheckoutSession): Reply {
  const { session, lineItems } = stored;

  if (session.status === "expired") return expiredPage(stored);

  if (session.status === "complete") return successRedirect(stored);

  const rows = lineItems
    .map(
      (item) =>
        `<div class="row"><span>${escapeHtml(item.name)}${
          item.quantity > 1 ? ` × ${item.quantity}` : ""
        }</span><span>${formatAmount(item.unitAmount * item.quantity, item.currency)}</span></div>`,
    )
    .join("");

  const expires = new Date(session.expires_at * 1000).toLocaleTimeString("en-NZ");

  const cancel = session.cancel_url
    ? `<a class="button" href="${escapeHtml(session.cancel_url)}">Cancel</a>`
    : "";

  return html(
    page(
      "Checkout",
      `<h1>Pay ${formatAmount(session.amount_total, session.currency)}</h1>
      <p class="muted">${escapeHtml(session.customer_email ?? "No email")}</p>
      <div style="margin-top:16px">${rows}
        <div class="row total"><span>Total</span><span>${formatAmount(session.amount_total, session.currency)}</span></div>
      </div>
      <div class="actions">
        <form method="post" action="/checkout/${session.id}/pay"><button class="primary">Pay</button></form>
        <form method="post" action="/checkout/${session.id}/pay-delayed"><button>Pay without webhook</button></form>
        ${cancel}
        <form method="post" action="/checkout/${session.id}/expire"><button>Let it expire</button></form>
      </div>
      <p class="muted" style="margin-top:16px">Expires on its own at ${escapeHtml(expires)}.</p>`,
    ),
  );
}

function retrievePaymentIntent(id: string, origin: string): Reply {
  const alreadyStored = Boolean(state.paymentIntents[id]);
  let paymentIntent = state.paymentIntents[id];

  if (!paymentIntent) {
    const stored = Object.values(state.checkoutSessions).find(
      (checkout) => checkout.session.payment_intent === id,
    );

    if (!stored) {
      return stripeError("v1", 404, {
        code: "resource_missing",
        param: "payment_intent",
        message: `No such payment_intent: '${id}'`,
      });
    }

    paymentIntent = succeededPaymentIntent(id, stored.session, origin);
    state.paymentIntents[id] = paymentIntent;
  }

  const receiptUrl = `${origin}/receipts/${paymentIntent.latest_charge.id}`;
  const changed = paymentIntent.latest_charge.receipt_url !== receiptUrl;

  paymentIntent.latest_charge.receipt_url = receiptUrl;

  if (!alreadyStored || changed) save();

  return json(paymentIntent);
}

function receiptPage(chargeId: string): Reply {
  const paymentIntent = Object.values(state.paymentIntents).find(
    (intent) => intent.latest_charge.id === chargeId,
  );

  if (!paymentIntent)
    return html(
      page(
        "Receipt not found",
        "<h1>Receipt not found</h1><p>The Stripe emulator has no charge with this ID. Check the receipt link.</p>",
      ),
      404,
    );

  return html(
    page(
      "Payment receipt",
      `<h1>Payment receipt</h1>
      <div class="row"><span>Amount paid</span><span>${formatAmount(paymentIntent.amount, paymentIntent.currency)}</span></div>
      <div class="row"><span>Charge</span><span>${escapeHtml(chargeId)}</span></div>`,
    ),
  );
}

function hostedAction<R>(
  act: (stored: StoredCheckoutSession, req: EmulatorRequest) => Effect.Effect<Reply, never, R>,
): RouteHandler<R | CheckoutWebhooks> {
  return Effect.fnUntraced(function* (req, { id = "" }) {
    const stored = state.checkoutSessions[id];

    if (!stored)
      return html(
        page(
          "Not found",
          "<h1>No such checkout session</h1><p>Check this checkout in the local Convex deployment that created it.</p>",
        ),
        404,
      );

    if (stored.session.status === "open" && stored.session.expires_at <= nowSeconds()) {
      yield* expire(stored);
    }

    if (stored.session.status !== "open") return checkoutPage(stored);

    return yield* act(stored, req);
  });
}

/** Routes for emulated Stripe Checkout Sessions, PaymentIntents, hosted checkout pages, and receipts. */
export const checkoutRoutes = [
  route(
    "POST",
    "/checkout/:id(.+)/pay-delayed",
    hostedAction((stored, req) =>
      Effect.map(pay(stored, false, req.origin), () => successRedirect(stored)),
    ),
  ),
  route("GET", "/v1/checkout/sessions", (req) =>
    Effect.sync(() =>
      json({
        object: "list",
        data: Object.values(state.checkoutSessions)
          .map((stored) => stored.session)
          .filter((session) => session.payment_intent === str(req.query, "payment_intent")),
        has_more: false,
        url: "/v1/checkout/sessions",
      }),
    ),
  ),
  route("POST", "/v1/checkout/sessions", (req) =>
    Effect.sync(() => withIdempotency(req.headers["idempotency-key"], () => createSession(req))),
  ),
  route("POST", "/v1/checkout/sessions/:id(.+)/expire", (_req, { id = "" }) => expireSession(id)),
  route("GET", "/v1/checkout/sessions/:id(.+)", (_req, { id = "" }) =>
    Effect.sync(() => retrieveSession(id)),
  ),
  route("GET", "/v1/payment_intents/:id(.+)", (req, { id = "" }) =>
    Effect.sync(() => retrievePaymentIntent(id, req.origin)),
  ),
  route("GET", "/receipts/:id(.+)", (_req, { id = "" }) => Effect.sync(() => receiptPage(id))),
  route(
    "GET",
    "/checkout/:id(.+)",
    hostedAction((stored) => Effect.sync(() => checkoutPage(stored))),
  ),
  route(
    "POST",
    "/checkout/:id(.+)/pay",
    hostedAction((stored, req) =>
      Effect.map(pay(stored, true, req.origin), () => successRedirect(stored)),
    ),
  ),
  route(
    "POST",
    "/checkout/:id(.+)/expire",
    hostedAction((stored) => Effect.map(expire(stored), () => expiredPage(stored))),
  ),
];
