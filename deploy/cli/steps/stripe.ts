/// <reference types="node" />
import { Result } from "effect";
import { z } from "zod";
import { STRIPE_API_VERSION } from "../../../convex/lib/stripeApiVersion.ts";
import { STRIPE_WEBHOOK_EVENTS, STRIPE_WEBHOOK_PATH } from "../../../shared/stripe-webhook.ts";
import { readConvexEnv, setConvexEnv } from "../convex.ts";
import type { CommandError, DeployCliError, DotenvValueError } from "../errors.ts";
import { askSecret } from "../prompt.ts";
import { requireSetting } from "../settings.ts";

const RESTRICTED_KEYS_URL = "https://dashboard.stripe.com/apikeys/create";

const STRIPE_API = "https://api.stripe.com/v1";

const endpointSchema = z.object({ id: z.string(), url: z.string(), status: z.string() });

async function stripe<T>(
  key: string,
  method: string,
  route: string,
  schema: z.ZodType<T>,
  body?: URLSearchParams,
): Promise<T> {
  const response = await fetch(`${STRIPE_API}${route}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Stripe-Version": STRIPE_API_VERSION },
    body,
  });

  const json: unknown = await response.json();

  if (!response.ok) {
    const error = z.object({ error: z.object({ message: z.string() }) }).safeParse(json);
    throw new Error(
      error.success ? error.data.error.message : `Stripe returned ${response.status}`,
    );
  }

  return schema.parse(json);
}

async function webhooksAt(key: string, url: string) {
  const existing = await stripe(
    key,
    "GET",
    "/webhook_endpoints?limit=100",
    z.object({ data: z.array(endpointSchema) }),
  );

  return existing.data.filter((endpoint) => endpoint.url === url);
}

async function createWebhook(key: string, url: string) {
  const body = new URLSearchParams({
    url,
    api_version: STRIPE_API_VERSION,
    description: "Huia",
  });

  for (const event of STRIPE_WEBHOOK_EVENTS) body.append("enabled_events[]", event);

  return await stripe(
    key,
    "POST",
    "/webhook_endpoints",
    endpointSchema.extend({ secret: z.string() }),
    body,
  );
}

async function replaceWebhook(
  key: string,
  deployKey: string,
  url: string,
): Promise<Result.Result<string, CommandError | DotenvValueError>> {
  const created = await createWebhook(key, url);

  const saved = await setConvexEnv(deployKey, {
    STRIPE_SECRET_KEY: key,
    STRIPE_WEBHOOK_SECRET: created.secret,
    STRIPE_WEBHOOK_ID: created.id,
  });

  return Result.map(saved, () => created.id);
}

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
 * @returns Nothing on success, or a `DeployCliError` when input ends, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export async function stripeStep(): Promise<Result.Result<void, DeployCliError>> {
  console.log(`
Paid Events take payment through Stripe. Create a restricted key at ${RESTRICTED_KEYS_URL}
with these permissions, and leave everything else as None:

  Checkout Sessions   Write
  PaymentIntents      Read
  Charges             Read
  Disputes            Read
  Refunds             Write
  Webhook Endpoints   Write   (setup uses it once to create the webhook)

Use a test-mode key to try Huia first. Leave it blank to skip; run huia setup stripe later.
`);

  const entered = await askSecret("Stripe restricted key");

  if (Result.isFailure(entered)) return Result.fail(entered.failure);

  const key = entered.success;

  if (!key) return Result.void;

  const settings = Result.all({
    siteUrl: requireSetting("CONVEX_SITE_URL"),
    deployKey: requireSetting("CONVEX_DEPLOY_KEY"),
  });

  if (Result.isFailure(settings)) return Result.fail(settings.failure);

  const { siteUrl, deployKey } = settings.success;
  const webhookUrl = `${siteUrl}${STRIPE_WEBHOOK_PATH}`;

  const [existing, savedId, savedSecret] = await Promise.all([
    webhooksAt(key, webhookUrl),
    readConvexEnv(deployKey, "STRIPE_WEBHOOK_ID"),
    readConvexEnv(deployKey, "STRIPE_WEBHOOK_SECRET"),
  ]);

  if (Result.isFailure(savedId)) return Result.fail(savedId.failure);

  if (Result.isFailure(savedSecret)) return Result.fail(savedSecret.failure);

  const keep = canKeepWebhook(existing, savedId.success, savedSecret.success);

  const activeId = keep
    ? Result.map(await setConvexEnv(deployKey, { STRIPE_SECRET_KEY: key }), () => savedId.success)
    : await replaceWebhook(key, deployKey, webhookUrl);

  if (Result.isFailure(activeId)) return Result.fail(activeId.failure);

  for (const endpoint of supersededWebhooks(existing, activeId.success)) {
    await stripe(key, "DELETE", `/webhook_endpoints/${endpoint.id}`, z.object({}).loose());
  }

  console.log(
    keep
      ? `Kept the webhook at ${webhookUrl} and saved the new key.`
      : `Stripe sends payment events to ${webhookUrl}.`,
  );

  return Result.void;
}
