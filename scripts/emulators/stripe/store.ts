/// <reference types="node" />
import { z } from "zod";
import { disputeStatusSchema, type DisputeStatus } from "../../../shared/payment-disputes.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Result } from "effect";
import { parseJson, type JsonValue } from "../../../shared/json.ts";
import { isRecord } from "../../lib/json.ts";
import { STRIPE_EMULATOR_STATE_FILE as STATE_FILE } from "./config.ts";
import type { Reply } from "./http.ts";

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

/** Parsed line item stored with a Checkout Session, using integer minor-unit `unitAmount`. */
export type LineItem = { name: string; currency: string; unitAmount: number; quantity: number };

/** Emulated Stripe Checkout Session record alongside its parsed `lineItems`. */
export type StoredCheckoutSession = {
  lineItems: LineItem[];
  session: {
    id: string;
    object: "checkout.session";
    amount_subtotal: number;
    amount_total: number;
    cancel_url: string | null;
    client_reference_id: string | null;
    created: number;
    currency: string;
    customer_details: { email: string | null; name: string | null } | null;
    customer_email: string | null;
    expires_at: number;
    livemode: false;
    metadata: Record<string, string>;
    mode: "payment";
    payment_intent: string | null;
    payment_status: "paid" | "unpaid";
    status: "open" | "complete" | "expired";
    success_url: string;
    url: string | null;
  };
};

type IdempotentReply = { createdAt: number; status: number; body: JsonValue };

/** Emulated succeeded Stripe PaymentIntent record with its `latest_charge` summary. */
export type StoredPaymentIntent = {
  id: string;
  object: "payment_intent";
  amount: number;
  currency: string;
  status: "succeeded";
  latest_charge: {
    id: string;
    object: "charge";
    amount: number;
    currency: string;
    payment_intent: string;
    receipt_url: string;
    status: "succeeded";
  };
};

/** Emulated succeeded Stripe Refund record linked to a PaymentIntent. */
export type StoredRefund = {
  id: string;
  object: "refund";
  amount: number;
  created: number;
  currency: string;
  payment_intent: string;
  status: "succeeded";
};

/** Emulated Stripe Payment dispute record linked to a PaymentIntent and charge. */
export type StoredDispute = {
  id: string;
  object: "dispute";
  payment_intent: string;
  charge: string;
  amount: number;
  status: DisputeStatus;
};

type State = {
  disputes: Record<string, StoredDispute>;
  checkoutSessions: Record<string, StoredCheckoutSession>;
  paymentIntents: Record<string, StoredPaymentIntent>;
  refunds: Record<string, StoredRefund>;
  idempotency: Record<string, IdempotentReply>;
};

function emptyState(): State {
  return { disputes: {}, checkoutSessions: {}, paymentIntents: {}, refunds: {}, idempotency: {} };
}

function isStoredCheckoutSession(value: unknown): value is StoredCheckoutSession {
  return isRecord(value) && Array.isArray(value.lineItems) && isRecord(value.session);
}

function isIdempotentReply(value: unknown): value is IdempotentReply {
  return (
    isRecord(value) &&
    typeof value.createdAt === "number" &&
    typeof value.status === "number" &&
    "body" in value
  );
}

function isStoredPaymentIntent(value: unknown): value is StoredPaymentIntent {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.amount === "number" &&
    isRecord(value.latest_charge) &&
    typeof value.latest_charge.receipt_url === "string"
  );
}

function isStoredRefund(value: unknown): value is StoredRefund {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.payment_intent === "string" &&
    typeof value.amount === "number"
  );
}

function load(): State {
  if (!existsSync(STATE_FILE)) return emptyState();

  try {
    const parsed = Result.getOrThrow(parseJson(readFileSync(STATE_FILE, "utf8")));

    if (!isRecord(parsed)) return emptyState();
    const state = emptyState();

    const disputes = z
      .record(
        z.string(),
        z.object({
          id: z.string(),
          object: z.literal("dispute"),
          payment_intent: z.string(),
          charge: z.string(),
          amount: z.number(),
          status: disputeStatusSchema,
        }),
      )
      .safeParse(parsed.disputes);

    if (disputes.success) state.disputes = disputes.data;

    if (isRecord(parsed.checkoutSessions)) {
      for (const [id, session] of Object.entries(parsed.checkoutSessions)) {
        if (isStoredCheckoutSession(session)) state.checkoutSessions[id] = session;
      }
    }

    if (isRecord(parsed.paymentIntents)) {
      for (const [id, paymentIntent] of Object.entries(parsed.paymentIntents)) {
        if (isStoredPaymentIntent(paymentIntent)) state.paymentIntents[id] = paymentIntent;
      }
    }

    if (isRecord(parsed.refunds)) {
      for (const [id, refund] of Object.entries(parsed.refunds)) {
        if (isStoredRefund(refund)) state.refunds[id] = refund;
      }
    }

    if (isRecord(parsed.idempotency)) {
      for (const [key, reply] of Object.entries(parsed.idempotency)) {
        if (isIdempotentReply(reply)) state.idempotency[key] = reply;
      }
    }

    return state;
  } catch {
    return emptyState();
  }
}

/** In-memory Stripe emulator state hydrated from disk on module load, falling back to an empty store if missing or invalid. */
export const state: State = load();

/** Resets all collections in `state` to empty objects in place without writing to disk. */
export function clearState() {
  Object.assign(state, emptyState());
}

function idempotencyCurrent(entry: IdempotentReply): boolean {
  return entry.createdAt >= Date.now() - IDEMPOTENCY_TTL_MS;
}

/** Prunes expired idempotency entries older than 24 hours and persists `state` to `STRIPE_EMULATOR_STATE_FILE`. */
export function save() {
  for (const [key, entry] of Object.entries(state.idempotency)) {
    if (!idempotencyCurrent(entry)) delete state.idempotency[key];
  }

  mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state));
}

/** Replays a cached `< 500` JSON reply within the 24-hour TTL when `key` matches, or executes `run` and caches eligible JSON responses. */
export async function withIdempotency(
  key: string | undefined,
  run: () => Reply | Promise<Reply>,
): Promise<Reply> {
  const previous = key ? state.idempotency[key] : undefined;

  if (previous && idempotencyCurrent(previous)) {
    return {
      kind: "json",
      status: previous.status,
      body: structuredClone(previous.body),
      headers: { "Idempotent-Replayed": "true" },
    };
  }

  const reply = await run();

  if (key && reply.kind === "json" && reply.status < 500) {
    state.idempotency[key] = {
      createdAt: Date.now(),
      status: reply.status,
      body: structuredClone(reply.body),
    };
    save();
  }

  return reply;
}
