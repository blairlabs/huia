import { Stripe } from "stripe";
import { ConvexError } from "convex/values";
import { env } from "@/convex/_generated/server";
import { parseEmulatorUrl } from "@/convex/lib/emulatorUrl";
import { isLocalDeployment } from "@/convex/lib/localMode";
import { STRIPE_API_VERSION } from "@/convex/lib/stripeApiVersion";

type StripeConfig = NonNullable<ConstructorParameters<typeof Stripe>[1]>;

function emulatorHost(): Pick<StripeConfig, "host" | "port" | "protocol"> {
  const endpoint = isLocalDeployment() ? parseEmulatorUrl(env.STRIPE_API_BASE_URL) : undefined;

  if (!endpoint) return {};

  return {
    host: endpoint.host,
    port: endpoint.port?.toString(),
    protocol: endpoint.secure ? "https" : "http",
  };
}

/**
 * Instantiates a configured Stripe client using `STRIPE_SECRET_KEY`, routing requests to
 * `STRIPE_API_BASE_URL` in local deployments and throwing `ConvexError` if the secret key is
 * missing.
 */
export function getStripe(): Stripe {
  const key = env.STRIPE_SECRET_KEY;

  if (!key) throw new ConvexError("Stripe is not configured");

  return new Stripe(key, {
    apiVersion: STRIPE_API_VERSION,
    typescript: true,
    ...emulatorHost(),
  });
}
