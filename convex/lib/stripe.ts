import Stripe from "stripe";
import { ConvexError } from "convex/values";
import { isLocalDeployment } from "./localMode";

type StripeConfig = NonNullable<ConstructorParameters<typeof Stripe>[1]>;

/**
 * `pnpm dev` sets STRIPE_API_BASE_URL to the in-repo Stripe emulator
 * (scripts/emulators/stripe). Honoured only on a local backend, so a cloud
 * deployment always talks to Stripe.
 */
function emulatorHost(): Pick<StripeConfig, "host" | "port" | "protocol"> {
  const baseUrl = process.env.STRIPE_API_BASE_URL;
  if (!baseUrl || !isLocalDeployment()) return {};
  const url = new URL(baseUrl);
  return {
    host: url.hostname,
    port: url.port || undefined,
    protocol: url.protocol === "http:" ? "http" : "https",
  };
}

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new ConvexError("Stripe is not configured");
  return new Stripe(key, {
    apiVersion: "2026-06-24.dahlia",
    typescript: true,
    ...emulatorHost(),
  });
}
