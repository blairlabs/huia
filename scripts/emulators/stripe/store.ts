/// <reference types="node" />
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isRecord, parseJson, type JsonValue } from "../../lib/json.ts";
import { STRIPE_EMULATOR_STATE_FILE as STATE_FILE } from "./config.ts";
import type { Reply } from "./http.ts";

// Emulator state, persisted to STRIPE_EMULATOR_STATE_FILE.
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export type LineItem = { name: string; currency: string; unitAmount: number; quantity: number };

/** A v1 checkout session in wire shape, plus what the hosted page needs. */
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

/** A v1 refund in wire shape. */
export type StoredRefund = {
  id: string;
  object: "refund";
  amount: number;
  created: number;
  currency: string;
  payment_intent: string;
  status: "succeeded";
};

type State = {
  checkoutSessions: Record<string, StoredCheckoutSession>;
  refunds: Record<string, StoredRefund>;
  idempotency: Record<string, IdempotentReply>;
};

function emptyState(): State {
  return { checkoutSessions: {}, refunds: {}, idempotency: {} };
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
    const parsed = parseJson(readFileSync(STATE_FILE, "utf8"));

    if (!isRecord(parsed)) return emptyState();
    const state = emptyState();

    if (isRecord(parsed.checkoutSessions)) {
      for (const [id, session] of Object.entries(parsed.checkoutSessions)) {
        if (isStoredCheckoutSession(session)) state.checkoutSessions[id] = session;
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

export const state: State = load();

/** Drops every checkout and idempotency record. */
export function clearState() {
  Object.assign(state, emptyState());
}

function idempotencyCurrent(entry: IdempotentReply): boolean {
  return entry.createdAt >= Date.now() - IDEMPOTENCY_TTL_MS;
}

export function save() {
  for (const [key, entry] of Object.entries(state.idempotency)) {
    if (!idempotencyCurrent(entry)) delete state.idempotency[key];
  }

  mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state));
}

/**
 * Replays the stored reply for a repeated idempotency key, like Stripe does.
 * Server errors are not stored, so a retry runs again, and the stored body is a
 * snapshot, so paying or expiring the live session does not change a replay.
 * Entries older than 24 hours are ignored here; `save()` drops them.
 */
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
