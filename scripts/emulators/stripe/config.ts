import path from "node:path";
import { ROOT } from "../../lib/convex.ts";

/** Synthetic Stripe secret API key configured when running against the local Stripe emulator. */
export const STRIPE_EMULATOR_SECRET_KEY = "huia-dev-stripe-key";

/** HMAC signing secret used by the Stripe emulator to sign `Stripe-Signature` webhook headers. */
export const STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET = "huia-dev-stripe-checkout-webhook";

/** Environment variable name holding the TCP port assigned to the local Stripe emulator. */
export const STRIPE_EMULATOR_PORT_ENV = "STRIPE_EMULATOR_PORT";

/** Environment variable name overriding the Stripe emulator state file path, so tests never touch the developer's state. */
export const STRIPE_EMULATOR_STATE_FILE_ENV = "STRIPE_EMULATOR_STATE_FILE";

/** Absolute path to the JSON file persisting the Stripe emulator's sessions, payments, refunds, disputes, and idempotency cache, or the `STRIPE_EMULATOR_STATE_FILE_ENV` override. */
export const STRIPE_EMULATOR_STATE_FILE =
  process.env[STRIPE_EMULATOR_STATE_FILE_ENV] ?? path.join(ROOT, ".convex/stripe-emulator.json");

/** Environment variable name overriding the port of the Convex site that receives the emulator's webhooks, for a backend other than the one `pnpm dev` runs. A port, so that webhooks can't leave this machine. */
export const STRIPE_EMULATOR_WEBHOOK_PORT_ENV = "STRIPE_EMULATOR_WEBHOOK_PORT";

/** Port from the `STRIPE_EMULATOR_WEBHOOK_PORT_ENV` override, or `undefined` to look up the backend that `pnpm dev` runs. */
export const STRIPE_EMULATOR_WEBHOOK_PORT = process.env[STRIPE_EMULATOR_WEBHOOK_PORT_ENV];

/** Service identifier key for the Stripe emulator in the saved dev-port registry. */
export const STRIPE_EMULATOR_SERVICE = "stripe";
