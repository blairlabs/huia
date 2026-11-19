/// <reference types="node" />
import path from "node:path";
import { ROOT } from "../../lib/convex.ts";
import { STRIPE_API_VERSION } from "../../../convex/lib/stripeApiVersion.ts";

export const STRIPE_EMULATOR_SECRET_KEY = "trestle-dev-stripe-key";
export const STRIPE_EMULATOR_CHECKOUT_WEBHOOK_SECRET = "trestle-dev-stripe-checkout-webhook";

export const STRIPE_EMULATOR_PORT_ENV = "STRIPE_EMULATOR_PORT";

export { STRIPE_API_VERSION };

export const STRIPE_EMULATOR_STATE_FILE = path.join(ROOT, ".convex/stripe-emulator.json");

export const STRIPE_EMULATOR_SERVICE = "stripe";
