import { Stripe } from "stripe";
import { ConvexError } from "convex/values";
import { parseEmulatorUrl } from "./emulatorUrl";
import { isLocalDeployment } from "./localMode";
import { STRIPE_API_VERSION } from "./stripeApiVersion";

type StripeConfig = NonNullable<ConstructorParameters<typeof Stripe>[1]>;

/**
 * `pnpm dev` sets STRIPE_API_BASE_URL to the in-repo Stripe emulator
 * (scripts/emulators/stripe). Honoured only on a local backend, so a cloud
 * deployment always talks to Stripe.
 */
function emulatorHost(): Pick<StripeConfig, "host" | "port" | "protocol"> {
  const endpoint = isLocalDeployment()
    ? parseEmulatorUrl(process.env.STRIPE_API_BASE_URL)
    : undefined;

  if (!endpoint) return {};

  return {
    host: endpoint.host,
    port: endpoint.port?.toString(),
    protocol: endpoint.secure ? "https" : "http",
  };
}

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;

  if (!key) throw new ConvexError("Stripe is not configured");

  return new Stripe(key, {
    apiVersion: STRIPE_API_VERSION,
    typescript: true,
    ...emulatorHost(),
  });
}
