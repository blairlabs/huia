import { isString } from "../../lib/json.ts";
import {
  header,
  html,
  json,
  list,
  nowSeconds,
  obj,
  randomId,
  redirect,
  str,
  stripeError,
  type EmulatorRequest,
  type Params,
  type Reply,
  type Route,
} from "./http.ts";
import { escapeHtml, formatAmount, page } from "./pages.ts";
import {
  save,
  state,
  withIdempotency,
  type LineItem,
  type StoredCheckoutSession,
} from "./store.ts";
import { deliverCheckoutEvent } from "./webhooks.ts";

const MIN_EXPIRY_SECONDS = 30 * 60;
const MAX_EXPIRY_SECONDS = 24 * 60 * 60;

const invalid = (message: string, param?: string) =>
  stripeError("v1", 400, { message, param, code: param ? "parameter_invalid" : undefined });

function noSuchSession(id: string): Reply {
  return stripeError("v1", 404, {
    code: "resource_missing",
    param: "session",
    message: `No such checkout.session: '${id}'`,
  });
}

function parseLineItems(body: Params): LineItem[] | Reply {
  const items = list(body.line_items);

  if (items.length === 0) return invalid("Missing required param: line_items.", "line_items");
  const parsed: LineItem[] = [];

  for (const [i, raw] of items.entries()) {
    const item = obj(raw);

    if (str(item, "price")) {
      return invalid("Stripe emulator: only inline price_data line items are implemented.");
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
    return invalid("Stripe emulator: only mode=payment is implemented.", "mode");
  }

  const successUrl = str(body, "success_url");

  if (!successUrl) return invalid("Missing required param: success_url.", "success_url");
  const lineItems = parseLineItems(body);

  if (!Array.isArray(lineItems)) return lineItems;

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
      currency: lineItems[0].currency,
      customer_details: null,
      customer_email: str(body, "customer_email") ?? null,
      expires_at: expiresAt,
      livemode: false,
      metadata: Object.fromEntries(
        Object.entries(obj(body.metadata)).map(([key, value]) => [
          key,
          isString(value) ? value : JSON.stringify(value),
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

  if (!stored) return noSuchSession(id);

  return json(stored.session);
}

async function expire(stored: StoredCheckoutSession) {
  stored.session.status = "expired";
  stored.session.url = null;
  save();
  console.log(`checkout ${stored.session.id} expired`);
  await deliverCheckoutEvent("checkout.session.expired", stored.session);
}

export async function expireDueSessions() {
  const now = nowSeconds();

  for (const stored of Object.values(state.checkoutSessions)) {
    if (stored.session.status === "open" && stored.session.expires_at <= now) await expire(stored);
  }
}

async function pay(stored: StoredCheckoutSession, deliverWebhook = true) {
  const { session } = stored;
  session.status = "complete";
  session.payment_status = "paid";
  session.payment_intent = randomId("pi", 24);
  session.customer_details = { email: session.customer_email, name: null };
  session.url = null;
  save();
  console.log(`checkout ${session.id} paid`);

  if (deliverWebhook) await deliverCheckoutEvent("checkout.session.completed", session);
}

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

function hostedAction(act: (stored: StoredCheckoutSession) => Promise<Reply>): Route["handler"] {
  return async (_req, [id]) => {
    const stored = state.checkoutSessions[id];

    if (!stored) return html(page("Not found", "<h1>No such checkout session</h1>"), 404);

    if (stored.session.status === "open" && stored.session.expires_at <= nowSeconds()) {
      await expire(stored);
    }

    if (stored.session.status !== "open") return checkoutPage(stored);

    return await act(stored);
  };
}

export const checkoutRoutes: Route[] = [
  {
    method: "POST",
    pattern: /^\/checkout\/([^/]+)\/pay-delayed$/,
    handler: hostedAction(async (stored) => {
      await pay(stored, false);

      return successRedirect(stored);
    }),
  },
  {
    method: "GET",
    pattern: /^\/v1\/checkout\/sessions$/,
    handler: (req) =>
      json({
        object: "list",
        data: Object.values(state.checkoutSessions)
          .map((stored) => stored.session)
          .filter((session) => session.payment_intent === str(req.query, "payment_intent")),
        has_more: false,
        url: "/v1/checkout/sessions",
      }),
  },
  {
    method: "POST",
    pattern: /^\/v1\/checkout\/sessions$/,
    handler: (req) => withIdempotency(header(req, "Idempotency-Key"), () => createSession(req)),
  },
  {
    method: "GET",
    pattern: /^\/v1\/checkout\/sessions\/([^/]+)$/,
    handler: (_req, [id]) => retrieveSession(id),
  },
  {
    method: "GET",
    pattern: /^\/checkout\/([^/]+)$/,
    handler: hostedAction((stored) => Promise.resolve(checkoutPage(stored))),
  },
  {
    method: "POST",
    pattern: /^\/checkout\/([^/]+)\/pay$/,
    handler: hostedAction(async (stored) => {
      await pay(stored);

      return successRedirect(stored);
    }),
  },
  {
    method: "POST",
    pattern: /^\/checkout\/([^/]+)\/expire$/,
    handler: hostedAction(async (stored) => {
      await expire(stored);

      return expiredPage(stored);
    }),
  },
];
