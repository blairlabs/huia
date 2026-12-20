/// <reference types="node" />
import { setTimeout as sleep } from "node:timers/promises";
import { Result } from "effect";
import { z } from "zod";
import { setConvexEnv } from "../convex.ts";
import type {
  DeployCliError,
  HttpRequestError,
  PromptInputEndedError,
  ServiceApiError,
} from "../errors.ts";
import { callProviderApi } from "../provider-api.ts";
import { askRequired, askSecret, waitForEnter } from "../prompt.ts";
import { requireSetting } from "../settings.ts";

const RESEND_KEYS_URL = "https://resend.com/api-keys";

const RESEND_API = "https://api.resend.com";

const POLL_MS = 15_000;

const recordSchema = z.object({
  type: z.string(),
  name: z.string(),
  value: z.string(),
  priority: z.number().optional(),
});

const domainSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  records: z.array(recordSchema).default([]),
});

const resendRefusal = z.object({ message: z.string() }).transform((error) => error.message);

type ResendFailure = ServiceApiError | HttpRequestError;

function resend<T>(
  key: string,
  method: string,
  route: string,
  schema: z.ZodType<T>,
  body?: string,
): Promise<Result.Result<T, ResendFailure>> {
  return callProviderApi(
    {
      provider: "Resend",
      key,
      method,
      url: `${RESEND_API}${route}`,
      headers: { "Content-Type": "application/json" },
      body,
    },
    schema,
    resendRefusal,
  );
}

async function findOrAddDomain(
  key: string,
  name: string,
): Promise<Result.Result<z.infer<typeof domainSchema>, ResendFailure>> {
  const listed = await resend(
    key,
    "GET",
    "/domains",
    z.object({ data: z.array(domainSchema.pick({ id: true, name: true })) }),
  );

  if (Result.isFailure(listed)) return Result.fail(listed.failure);

  const existing = listed.success.data.find((domain) => domain.name === name);

  if (existing) return await resend(key, "GET", `/domains/${existing.id}`, domainSchema);

  return await resend(key, "POST", "/domains", domainSchema, JSON.stringify({ name }));
}

const DOMAIN = /^[a-z\d-]+(?:\.[a-z\d-]+)+$/;

function senderDomain(from: string): string | null {
  const address = /<([^<>\s]+)>$/.exec(from.trim())?.[1] ?? from.trim();
  const at = address.lastIndexOf("@");
  const domain = address.slice(at + 1).toLowerCase();

  return at > 0 && DOMAIN.test(domain) ? domain : null;
}

function printRecords(domain: z.infer<typeof domainSchema>): void {
  console.log(`\nAdd these DNS records for ${domain.name} at your DNS provider:\n`);

  for (const record of domain.records) {
    const priority = record.priority === undefined ? "" : `  priority ${record.priority}`;
    console.log(`  ${record.type.padEnd(5)}  ${record.name}  ${record.value}${priority}`);
  }

  console.log("");
}

async function waitUntilVerified(
  key: string,
  domainId: string,
): Promise<Result.Result<void, PromptInputEndedError | ResendFailure>> {
  for (;;) {
    const entered = await waitForEnter("When the records are in place,");

    if (Result.isFailure(entered)) return entered;

    const verifying = await resend(
      key,
      "POST",
      `/domains/${domainId}/verify`,
      z.object({}).loose(),
    );

    if (Result.isFailure(verifying)) return Result.fail(verifying.failure);

    for (;;) {
      const checked = await resend(key, "GET", `/domains/${domainId}`, domainSchema);

      if (Result.isFailure(checked)) return Result.fail(checked.failure);

      const domain = checked.success;

      if (domain.status === "verified") return Result.void;

      if (domain.status !== "pending" && domain.status !== "not_started") {
        console.log(`Resend reports ${domain.status}. Check the records below, then try again.`);
        printRecords(domain);
        break;
      }

      console.log(`Domain status: ${domain.status}. Checking again in 15 seconds…`);
      await sleep(POLL_MS);
    }
  }
}

/**
 * Configures Resend delivery for all outgoing email, including confirmations, Tickets, Campaigns, and Verification codes (skipped if the API key is blank).
 *
 * @returns Nothing on success, or a `DeployCliError` when input ends, Resend refuses a request or cannot be reached, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export async function emailStep(): Promise<Result.Result<void, DeployCliError>> {
  console.log(`
Huia sends confirmations, tickets and campaigns through Resend. Create a key with
full access at ${RESEND_KEYS_URL}. Leave it blank to skip; run huia setup email later.
`);

  const entered = await askSecret("Resend API key");

  if (Result.isFailure(entered)) return Result.fail(entered.failure);

  const key = entered.success;

  if (!key) return Result.void;

  let from = "";
  let domainName: string | null = null;

  while (!domainName) {
    const sender = await askRequired(
      "Send email from, for example Example Club <events@mail.example.org>",
    );

    if (Result.isFailure(sender)) return Result.fail(sender.failure);

    from = sender.success;
    domainName = senderDomain(from);

    if (!domainName) {
      console.log(
        `${from} has no domain Huia can send from. Enter an address such as events@mail.example.org.`,
      );
    }
  }

  const found = await findOrAddDomain(key, domainName);

  if (Result.isFailure(found)) return Result.fail(found.failure);

  const domain = found.success;

  if (domain.status !== "verified") {
    printRecords(domain);

    const verified = await waitUntilVerified(key, domain.id);

    if (Result.isFailure(verified)) return verified;
  }

  const deployKey = requireSetting("CONVEX_DEPLOY_KEY");

  if (Result.isFailure(deployKey)) return Result.fail(deployKey.failure);

  const saved = await setConvexEnv(deployKey.success, { RESEND_API_KEY: key, EMAIL_FROM: from });

  if (Result.isFailure(saved)) return Result.fail(saved.failure);

  console.log(`Huia sends email as ${from}.`);

  return Result.void;
}
