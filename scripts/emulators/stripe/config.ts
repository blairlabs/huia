/// <reference types="node" />
import path from "node:path";
import { ROOT } from "../../lib/convex.ts";
import { STRIPE_API_VERSION } from "../../../convex/lib/stripeApiVersion.ts";

// Fixed credentials shared by the Stripe emulator and the local Convex
// deployment (`pnpm dev` pushes them as Convex env). Deliberately not
// Stripe-shaped: real-looking `sk_`/`whsec_` prefixes trip secret scanners,
// and the SDK never checks the format, only that signatures match.
export const STRIPE_EMULATOR_SECRET_KEY = "lectern-dev-stripe-key";
export const STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET = "lectern-dev-stripe-checkout-webhook";
export const STRIPE_EMULATOR_ACCOUNTS_WEBHOOK_SECRET = "lectern-dev-stripe-accounts-webhook";

/** Environment the launcher passes to the emulator process. */
export const STRIPE_EMULATOR_PORT_ENV = "STRIPE_EMULATOR_PORT";

/** Stamped on v1 events; the same version `getStripe()` pins. */
export { STRIPE_API_VERSION };

// Emulator state, persisted next to the local Convex backend's own state so
// connected accounts and open checkouts survive a `pnpm dev` restart, and go
// away with the checkout. `pnpm db:reset` clears it along with the database
// (see reset.ts), so no account or checkout outlives the rows that point at it.
export const STRIPE_EMULATOR_STATE_FILE = path.join(ROOT, ".convex/stripe-emulator.json");

/** Port name in .dev-ports.json, shared with the launcher's service entry. */
export const STRIPE_EMULATOR_SERVICE = "stripe";
