/// <reference types="node" />
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { STRIPE_EMULATOR_STATE_FILE as STATE_FILE } from "./config.ts";
import type { Reply } from "./http.ts";

// Emulator state, persisted to STRIPE_EMULATOR_STATE_FILE.
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export type CapabilityStatus = "active" | "pending" | "restricted" | "unsupported";

/** A v2 account, minus the wire-only `object`/include handling (see accounts.ts). */
export type StoredAccount = {
  id: string;
  created: string;
  contact_email: string | null;
  display_name: string | null;
  dashboard: string | null;
  identity: { country: string } | null;
  defaults: unknown;
  metadata: Record<string, string>;
  cardPayments: { requested: boolean; status: CapabilityStatus };
};

export type LineItem = { name: string; currency: string; unitAmount: number; quantity: number };

/** A v1 checkout session in wire shape, plus what the hosted page needs. */
export type StoredCheckoutSession = {
  account: string;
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

export type StoredAccountLink = {
  account: string;
  refreshUrl: string;
  returnUrl: string;
  expiresAt: number;
  used: boolean;
};

export type V2Event = {
  id: string;
  object: "v2.core.event";
  type: string;
  created: string;
  livemode: false;
  related_object: { id: string; type: string; url: string };
  data: Record<string, unknown>;
};

type IdempotentReply = { createdAt: number; status: number; body: unknown };

type State = {
  accounts: Record<string, StoredAccount>;
  checkoutSessions: Record<string, StoredCheckoutSession>;
  accountLinks: Record<string, StoredAccountLink>;
  events: Record<string, V2Event>;
  idempotency: Record<string, IdempotentReply>;
};

function emptyState(): State {
  return { accounts: {}, checkoutSessions: {}, accountLinks: {}, events: {}, idempotency: {} };
}

function load(): State {
  const empty = emptyState();
  if (!existsSync(STATE_FILE)) return empty;
  try {
    return { ...empty, ...(JSON.parse(readFileSync(STATE_FILE, "utf8")) as Partial<State>) };
  } catch {
    return empty;
  }
}

export const state: State = load();

/** Drops every account, checkout, link, event, and idempotency record. */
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
 * Keys are scoped to the account the request acts as. Server errors are not
 * stored, so a retry runs again. The stored body is a snapshot, so paying or
 * expiring the live session does not change a replay. Entries older than 24
 * hours are ignored here. `save()` only drops them when something else writes.
 */
export async function withIdempotency(
  key: string | undefined,
  scope: string,
  run: () => Reply | Promise<Reply>,
): Promise<Reply> {
  const scopedKey = key ? `${scope}:${key}` : undefined;
  const previous = scopedKey ? state.idempotency[scopedKey] : undefined;
  if (previous && idempotencyCurrent(previous)) {
    return {
      kind: "json",
      status: previous.status,
      body: structuredClone(previous.body),
      headers: { "Idempotent-Replayed": "true" },
    };
  }
  const reply = await run();
  if (scopedKey && reply.kind === "json" && reply.status < 500) {
    state.idempotency[scopedKey] = {
      createdAt: Date.now(),
      status: reply.status,
      body: structuredClone(reply.body),
    };
    save();
  }
  return reply;
}
