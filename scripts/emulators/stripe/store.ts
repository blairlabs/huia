/// <reference types="node" />
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../../lib/convex.ts";
import type { Reply } from "./http.ts";

// Emulator state, persisted next to the local Convex backend's own state so
// connected accounts and open checkouts survive a `pnpm dev` restart, and go
// away with the checkout. `pnpm db:reset` leaves it alone: seeded accounts
// keep their pinned ids, and orphaned ones are simply never referenced again.
const STATE_FILE = path.join(ROOT, ".convex/stripe-emulator.json");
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

function load(): State {
  const empty: State = {
    accounts: {},
    checkoutSessions: {},
    accountLinks: {},
    events: {},
    idempotency: {},
  };
  if (!existsSync(STATE_FILE)) return empty;
  try {
    return { ...empty, ...(JSON.parse(readFileSync(STATE_FILE, "utf8")) as Partial<State>) };
  } catch {
    return empty;
  }
}

export const state: State = load();

export function save() {
  const cutoff = Date.now() - IDEMPOTENCY_TTL_MS;
  for (const [key, entry] of Object.entries(state.idempotency)) {
    if (entry.createdAt < cutoff) delete state.idempotency[key];
  }
  mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state));
}

/**
 * Replays the stored reply for a repeated idempotency key, like Stripe does.
 * Keys are scoped to the account the request acts as. Server errors are not
 * stored, so a retry runs again.
 */
export async function withIdempotency(
  key: string | undefined,
  scope: string,
  run: () => Reply | Promise<Reply>,
): Promise<Reply> {
  const scopedKey = key ? `${scope}:${key}` : undefined;
  const previous = scopedKey ? state.idempotency[scopedKey] : undefined;
  if (previous) {
    return {
      kind: "json",
      status: previous.status,
      body: previous.body,
      headers: { "Idempotent-Replayed": "true" },
    };
  }
  const reply = await run();
  if (scopedKey && reply.kind === "json" && reply.status < 500) {
    state.idempotency[scopedKey] = {
      createdAt: Date.now(),
      status: reply.status,
      body: reply.body,
    };
    save();
  }
  return reply;
}
