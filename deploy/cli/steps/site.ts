/// <reference types="node" />
import { Match, Result } from "effect";
import { createTunnel } from "../cloudflare.ts";
import { removeService, writeServiceFiles } from "../docker.ts";
import type { DeployCliError, PromptInputEndedError } from "../errors.ts";
import { ask, askRequired, askSecret } from "../prompt.ts";
import { retryWhileUnreachable } from "../retry.ts";
import { readSetting, updateServiceEnv, updateSettings } from "../settings.ts";
import type { SiteMode } from "../settings.ts";

const HOSTNAME =
  /^(?=.{1,253}$)[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)+$/;

const CLOUDFLARE_TOKEN_URL = "https://dash.cloudflare.com/profile/api-tokens";

async function askHostname(): Promise<Result.Result<string, PromptInputEndedError>> {
  for (;;) {
    const entered = await askRequired("Hostname for Huia, for example events.example.org");

    if (Result.isFailure(entered)) return entered;

    const answer = entered.success
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");

    if (HOSTNAME.test(answer)) return Result.succeed(answer);

    console.log(`${answer} is not a hostname. Enter just the name, without a path.`);
  }
}

async function askSiteMode(): Promise<Result.Result<SiteMode, PromptInputEndedError>> {
  console.log(`
How will people reach this server?

  1. A domain whose A record points at this machine. Caddy listens on ports 80 and 443
     and gets the HTTPS certificate.
  2. A Cloudflare Tunnel, for a machine with no open inbound ports. The hostname must be
     on a zone in your Cloudflare account.
`);

  return Result.map(await ask("Choose 1 or 2", "1"), (choice) =>
    choice === "2" ? "cloudflared" : "caddy",
  );
}

async function setUpTunnel(hostname: string): Promise<Result.Result<void, DeployCliError>> {
  console.log(`
Create a Cloudflare API token at ${CLOUDFLARE_TOKEN_URL}
Use "Create Custom Token" with these permissions:

  Account  Cloudflare Tunnel  Edit
  Zone     Zone               Read   (for the zone that holds ${hostname})
  Zone     DNS                Edit   (for the same zone)

Huia uses the token once to create the tunnel and its DNS record, and does not save it.
`);

  for (;;) {
    const apiToken = await askSecret("Cloudflare API token");

    if (Result.isFailure(apiToken)) return Result.fail(apiToken.failure);

    const tunnel = await retryWhileUnreachable(() => createTunnel(apiToken.success, hostname));

    if (Result.isFailure(tunnel)) {
      const reprompt = Match.value(tunnel.failure).pipe(
        Match.tag("CloudflareError", (error) => error.reason !== "UnexpectedResponse"),
        Match.orElse(() => false),
      );

      if (!reprompt) return Result.fail(tunnel.failure);

      console.log(tunnel.failure.message);
      continue;
    }

    const saved = updateServiceEnv("cloudflared", { TUNNEL_TOKEN: tunnel.success });

    if (Result.isFailure(saved)) return saved;

    const written = writeServiceFiles("cloudflared");

    if (Result.isFailure(written)) return written;

    console.log(`Created a tunnel for ${hostname}.`);

    return Result.void;
  }
}

/**
 * Prompts for the site exposure mode and hostname, writes the active proxy service files, and saves `HUIA_SITE` and `HUIA_APP_URL`.
 *
 * @returns Nothing on success, or a `DeployCliError` when input ends, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export async function siteStep(): Promise<Result.Result<void, DeployCliError>> {
  const modeAnswer = await askSiteMode();

  if (Result.isFailure(modeAnswer)) return Result.fail(modeAnswer.failure);

  const hostnameAnswer = await askHostname();

  if (Result.isFailure(hostnameAnswer)) return Result.fail(hostnameAnswer.failure);

  const mode = modeAnswer.success;
  const hostname = hostnameAnswer.success;
  const appUrl = `https://${hostname}`;

  const previous = Result.all({
    url: readSetting("HUIA_APP_URL"),
    mode: readSetting("HUIA_SITE"),
  });

  if (Result.isFailure(previous)) return Result.fail(previous.failure);

  if (mode === "cloudflared") {
    const tunnel = await setUpTunnel(hostname);

    if (Result.isFailure(tunnel)) return tunnel;
  } else {
    const caddySaved = updateServiceEnv("caddy", { HUIA_DOMAIN: hostname });

    if (Result.isFailure(caddySaved)) return caddySaved;

    const written = writeServiceFiles("caddy");

    if (Result.isFailure(written)) return written;
  }

  const removed = await removeService(mode === "cloudflared" ? "caddy" : "cloudflared");

  if (Result.isFailure(removed)) return removed;

  const settingsSaved = updateSettings({ HUIA_SITE: mode, HUIA_APP_URL: appUrl });

  if (Result.isFailure(settingsSaved)) return settingsSaved;

  if (previous.success.url && previous.success.url !== appUrl) {
    console.log(
      `The address changed from ${previous.success.url}. Run sudo huia setup backend, then sudo huia setup start.`,
    );
  } else if (previous.success.mode && previous.success.mode !== mode) {
    console.log("The site is offline until you run: sudo huia setup start");
  }

  return Result.void;
}
