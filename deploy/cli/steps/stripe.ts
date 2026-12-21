import { Console, Effect, Redacted } from "effect";
import { Prompt } from "effect/cli";
import type { HttpMethod } from "effect/http";
import { z } from "zod";
import { STRIPE_API_VERSION } from "../../../convex/lib/stripeApiVersion.ts";
import { STRIPE_WEBHOOK_EVENTS, STRIPE_WEBHOOK_PATH } from "../../../shared/stripe-webhook.ts";
import { ConvexCli } from "../convex-cli.ts";
import { ProviderApi } from "../provider-api.ts";
import { requireSetting } from "../settings.ts";

const RESTRICTED_KEYS_URL = "https://dashboard.stripe.com/apikeys/create";

const STRIPE_API = "https://api.stripe.com/v1";

const endpointSchema = z.object({ id: z.string(), url: z.string(), status: z.string() });

const stripeRefusal = z
  .object({ error: z.object({ message: z.string() }) })
  .transform((body) => body.error.message);

function stripe<T>(
  key: Redacted.Redacted,
  method: HttpMethod.HttpMethod,
  route: string,
  schema: z.ZodType<T>,
  body?: URLSearchParams,
) {
  return Effect.flatMap(ProviderApi, (api) =>
    api.request(
      {
        provider: "Stripe",
        key,
        method,
        url: `${STRIPE_API}${route}`,
        headers: { "Stripe-Version": STRIPE_API_VERSION },
        body,
      },
      schema,
      stripeRefusal,
    ),
  );
}

function webhooksAt(key: Redacted.Redacted, url: string) {
  return Effect.map(
    stripe(key, "GET", "/webhook_endpoints?limit=100", z.object({ data: z.array(endpointSchema) })),
    ({ data }) => data.filter((endpoint) => endpoint.url === url),
  );
}

function createWebhook(key: Redacted.Redacted, url: string) {
  const body = new URLSearchParams({
    url,
    api_version: STRIPE_API_VERSION,
    description: "Huia",
  });

  for (const event of STRIPE_WEBHOOK_EVENTS) body.append("enabled_events[]", event);

  return stripe(
    key,
    "POST",
    "/webhook_endpoints",
    endpointSchema.extend({ secret: z.string() }),
    body,
  );
}

const replaceWebhook = Effect.fn(function* (
  key: Redacted.Redacted,
  deployKey: string,
  url: string,
) {
  const created = yield* createWebhook(key, url);

  yield* (yield* ConvexCli).setEnv(deployKey, {
    STRIPE_SECRET_KEY: Redacted.value(key),
    STRIPE_WEBHOOK_SECRET: created.secret,
    STRIPE_WEBHOOK_ID: created.id,
  });

  return created.id;
});

/** Returns whether the saved webhook ID and secret are non-empty and the saved ID matches an enabled endpoint in `existing`. */
export function canKeepWebhook(
  existing: readonly { id: string; status: string }[],
  savedId: string,
  savedSecret: string,
): boolean {
  if (!savedId || !savedSecret) return false;

  return existing.some((endpoint) => endpoint.id === savedId && endpoint.status === "enabled");
}

/** Returns all webhook endpoints from `existing` whose `id` differs from `activeId`. */
export function supersededWebhooks<T extends { id: string }>(
  existing: readonly T[],
  activeId: string,
): T[] {
  return existing.filter((endpoint) => endpoint.id !== activeId);
}

/**
 * Prompts for a Stripe restricted key (skipping when blank), syncs the Convex Stripe secrets and webhook endpoint, and deletes superseded endpoints.
 *
 * @returns Nothing on success, or a `DeployCliError` when Stripe refuses a request or cannot be reached, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export const stripeStep = Effect.gen(function* () {
  yield* Console.log(`
Paid events take payment through Stripe. Create a restricted key at ${RESTRICTED_KEYS_URL}
with these permissions, and leave everything else as None:

  Checkout Sessions   Write
  PaymentIntents      Read
  Charges             Read
  Disputes            Read
  Refunds             Write
  Webhook Endpoints   Write   (setup uses it once to create the webhook)

Use a test-mode key to try Huia first. Leave it blank to skip; run huia setup stripe later.
`);

  const entered = yield* Prompt.Password({ message: "Stripe restricted key" });
  const key = Redacted.make(Redacted.value(entered).trim());

  if (!Redacted.value(key)) return;

  const { siteUrl, deployKey } = yield* Effect.all({
    siteUrl: requireSetting("CONVEX_SITE_URL"),
    deployKey: requireSetting("CONVEX_DEPLOY_KEY"),
  });

  const convex = yield* ConvexCli;
  const webhookUrl = `${siteUrl}${STRIPE_WEBHOOK_PATH}`;

  const [existing, savedId, savedSecret] = yield* Effect.all(
    [
      webhooksAt(key, webhookUrl),
      convex.readEnv(deployKey, "STRIPE_WEBHOOK_ID"),
      convex.readEnv(deployKey, "STRIPE_WEBHOOK_SECRET"),
    ],
    { concurrency: "unbounded" },
  );

  const keep = canKeepWebhook(existing, savedId, savedSecret);

  const activeId = keep
    ? yield* Effect.as(
        convex.setEnv(deployKey, { STRIPE_SECRET_KEY: Redacted.value(key) }),
        savedId,
      )
    : yield* replaceWebhook(key, deployKey, webhookUrl);

  for (const endpoint of supersededWebhooks(existing, activeId)) {
    yield* stripe(key, "DELETE", `/webhook_endpoints/${endpoint.id}`, z.object({}).loose());
  }

  yield* Console.log(
    keep
      ? `Kept the webhook at ${webhookUrl} and saved the new key.`
      : `Stripe sends payment events to ${webhookUrl}.`,
  );
});
