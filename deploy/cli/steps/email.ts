import { Console, Effect, Redacted, Schedule } from "effect";
import { Prompt } from "effect/cli";
import type { HttpMethod } from "effect/http";
import { z } from "zod";
import type { JsonValue } from "../../../shared/json.ts";
import { requiredAnswer } from "../answers.ts";
import { ConvexCli } from "../convex-cli.ts";
import { ProviderApi } from "../provider-api.ts";
import { requireSetting } from "../settings.ts";

const RESEND_KEYS_URL = "https://resend.com/api-keys";

const RESEND_API = "https://api.resend.com";

const POLL_INTERVAL = "15 seconds";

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

function resend<T>(
  key: Redacted.Redacted,
  method: HttpMethod.HttpMethod,
  route: string,
  schema: z.ZodType<T>,
  body?: JsonValue,
) {
  return Effect.flatMap(ProviderApi, (api) =>
    api.request(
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
    ),
  );
}

const findOrAddDomain = Effect.fn(function* (key: Redacted.Redacted, name: string) {
  const listed = yield* resend(
    key,
    "GET",
    "/domains",
    z.object({ data: z.array(domainSchema.pick({ id: true, name: true })) }),
  );

  const existing = listed.data.find((domain) => domain.name === name);

  if (existing) return yield* resend(key, "GET", `/domains/${existing.id}`, domainSchema);

  return yield* resend(key, "POST", "/domains", domainSchema, { name });
});

const DOMAIN = /^[a-z\d-]+(?:\.[a-z\d-]+)+$/;

function senderDomain(from: string): string | null {
  const address = /<([^<>\s]+)>$/.exec(from.trim())?.[1] ?? from.trim();
  const at = address.lastIndexOf("@");
  const domain = address.slice(at + 1).toLowerCase();

  return at > 0 && DOMAIN.test(domain) ? domain : null;
}

const printRecords = Effect.fn(function* (domain: z.infer<typeof domainSchema>) {
  yield* Console.log(`\nAdd these DNS records for ${domain.name} at your DNS provider:\n`);

  for (const record of domain.records) {
    const priority = record.priority === undefined ? "" : `  priority ${record.priority}`;
    yield* Console.log(`  ${record.type.padEnd(5)}  ${record.name}  ${record.value}${priority}`);
  }

  yield* Console.log("");
});

const waitUntilVerified = Effect.fn(function* (key: Redacted.Redacted, domainId: string) {
  for (;;) {
    yield* Prompt.String({ message: "When the records are in place, press Enter to continue" });
    yield* resend(key, "POST", `/domains/${domainId}/verify`, z.object({}).loose());

    const domain = yield* resend(key, "GET", `/domains/${domainId}`, domainSchema).pipe(
      Effect.repeat({
        schedule: Schedule.spaced(POLL_INTERVAL),
        while: ({ status }) =>
          status === "pending" || status === "not_started"
            ? Effect.as(
                Console.log(`Domain status: ${status}. Checking again in 15 seconds…`),
                true,
              )
            : false,
      }),
    );

    if (domain.status === "verified") return;

    yield* Console.log(`Resend reports ${domain.status}. Check the records below, then try again.`);
    yield* printRecords(domain);
  }
});

/**
 * Configures Resend delivery for all outgoing email, including confirmations, Tickets, Campaigns, and Verification codes (skipped if the API key is blank).
 *
 * @returns Nothing on success, or a `DeployCliError` when Resend refuses a request or cannot be reached, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export const emailStep = Effect.gen(function* () {
  yield* Console.log(`
Huia sends confirmations, tickets and campaigns through Resend. Create a key with
full access at ${RESEND_KEYS_URL}. Leave it blank to skip; run huia setup email later.
`);

  const entered = yield* Prompt.Password({ message: "Resend API key" });
  const key = Redacted.make(Redacted.value(entered).trim());

  if (!Redacted.value(key)) return;

  let from = "";
  let domainName: string | null = null;

  while (!domainName) {
    from = yield* Prompt.String({
      message: "Send email from, for example Example Club <events@mail.example.org>",
      validate: requiredAnswer,
    });
    domainName = senderDomain(from);

    if (!domainName) {
      yield* Console.log(
        `${from} has no domain Huia can send from. Enter an address such as events@mail.example.org.`,
      );
    }
  }

  const domain = yield* findOrAddDomain(key, domainName);

  if (domain.status !== "verified") {
    yield* printRecords(domain);
    yield* waitUntilVerified(key, domain.id);
  }

  const deployKey = yield* requireSetting("CONVEX_DEPLOY_KEY");

  yield* (yield* ConvexCli).setEnv(deployKey, {
    RESEND_API_KEY: Redacted.value(key),
    EMAIL_FROM: from,
  });
  yield* Console.log(`Huia sends email as ${from}.`);
});
