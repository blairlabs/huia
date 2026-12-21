import { Console, Effect, Match, Redacted, Result } from "effect";
import { Prompt } from "effect/cli";
import { Cloudflare } from "../cloudflare.ts";
import { isInstalled, removeService, writeServiceFiles } from "../docker.ts";
import { retryWhileUnreachable } from "../retry.ts";
import { readSetting, updateServiceEnv, updateSettings } from "../settings.ts";
import type { SiteMode } from "../settings.ts";

const HOSTNAME =
  /^(?=.{1,253}$)[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)+$/;

const CLOUDFLARE_TOKEN_URL = "https://dash.cloudflare.com/profile/api-tokens";

function hostnameAnswer(entered: string): Effect.Effect<string, string> {
  const answer = entered
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");

  if (!answer) return Effect.fail("This one is required.");

  return HOSTNAME.test(answer)
    ? Effect.succeed(answer)
    : Effect.fail(`${answer} is not a hostname. Enter just the name, without a path.`);
}

const askSiteMode = Prompt.Select<SiteMode>({
  message: "How will people reach this server?",
  choices: [
    {
      title: "A domain whose A record points at this machine",
      description: "Caddy listens on ports 80 and 443 and gets the HTTPS certificate.",
      value: "caddy",
    },
    {
      title: "A Cloudflare Tunnel",
      description:
        "For a machine with no open inbound ports. The hostname must be on a zone in your Cloudflare account.",
      value: "cloudflared",
    },
  ],
});

const setUpTunnel = Effect.fn(function* (hostname: string) {
  yield* Console.log(`
Create a Cloudflare API token at ${CLOUDFLARE_TOKEN_URL}
Use "Create Custom Token" with these permissions:

  Account  Cloudflare Tunnel  Edit
  Zone     Zone               Read   (for the zone that holds ${hostname})
  Zone     DNS                Edit   (for the same zone)

Huia uses the token once to create the tunnel and its DNS record, and does not save it.
`);

  const cloudflare = yield* Cloudflare;

  for (;;) {
    const entered = yield* Prompt.Password({ message: "Cloudflare API token" });
    const apiToken = Redacted.make(Redacted.value(entered).trim());

    const tunnel = yield* Effect.result(
      retryWhileUnreachable(cloudflare.createTunnel(apiToken, hostname)),
    );

    if (Result.isFailure(tunnel)) {
      const reprompt = Match.value(tunnel.failure).pipe(
        Match.tag("CloudflareError", (error) => error.reason !== "UnexpectedResponse"),
        Match.orElse(() => false),
      );

      if (!reprompt) return yield* Effect.fail(tunnel.failure);

      yield* Console.log(tunnel.failure.message);
      continue;
    }

    yield* updateServiceEnv("cloudflared", { TUNNEL_TOKEN: Redacted.value(tunnel.success) });
    yield* writeServiceFiles("cloudflared");
    yield* Console.log(`Created a tunnel for ${hostname}.`);

    return;
  }
});

/**
 * Prompts for the site exposure mode and hostname, writes the active proxy service files, and saves `HUIA_SITE` and `HUIA_APP_URL`.
 *
 * Checks the old proxy first, so one that cannot be checked stops the step before a tunnel changes DNS.
 *
 * @returns Nothing on success, or a `DeployCliError` when a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export const siteStep = Effect.gen(function* () {
  const mode = yield* askSiteMode;

  const hostname = yield* Prompt.String({
    message: "Hostname for Huia, for example events.example.org",
    validate: hostnameAnswer,
  });

  const appUrl = `https://${hostname}`;

  const previous = yield* Effect.all({
    url: readSetting("HUIA_APP_URL"),
    mode: readSetting("HUIA_SITE"),
  });

  const oldProxy = mode === "cloudflared" ? "caddy" : "cloudflared";

  yield* isInstalled(oldProxy);

  if (mode === "cloudflared") {
    yield* setUpTunnel(hostname);
  } else {
    yield* updateServiceEnv("caddy", { HUIA_DOMAIN: hostname });
    yield* writeServiceFiles("caddy");
  }

  yield* removeService(oldProxy);
  yield* updateSettings({ HUIA_SITE: mode, HUIA_APP_URL: appUrl });

  if (previous.url && previous.url !== appUrl) {
    yield* Console.log(
      `The address changed from ${previous.url}. Run sudo huia setup backend, then sudo huia setup start.`,
    );
  } else if (previous.mode && previous.mode !== mode) {
    yield* Console.log("The site is offline until you run: sudo huia setup start");
  }
});
