import { Console, Effect, Schedule } from "effect";
import { Prompt } from "effect/cli";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Dns, NetAddress } from "effect/net";
import { z } from "zod";
import { readCappedText } from "../../../convex/lib/outboundHttp.ts";
import { Docker, writeServiceFiles } from "../docker.ts";
import { SettingInvalidError, StartupTimeoutError } from "../errors.ts";
import { fetchStatus } from "../http.ts";
import { IMAGE } from "../paths.ts";
import { readRelease } from "../release.ts";
import { requireSetting, siteMode, updateServiceEnv } from "../settings.ts";

const HTTPS_TIMEOUT = "5 minutes";

const HTTPS_POLL_INTERVAL = "5 seconds";

/** Largest public IP answer read; an IPv4 address is at most 15 characters. */
const PUBLIC_IP_MAX_BYTES = 1024;

/** This machine's public IPv4 address, or `null` when the lookup service cannot be reached or answers with anything else. */
const publicIpv4 = Effect.gen(function* () {
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.withScope);

  const body = yield* client.get("https://api.ipify.org").pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap((response) => readCappedText(response, PUBLIC_IP_MAX_BYTES)),
    Effect.scoped,
    Effect.timeout("10 seconds"),
    Effect.catchTags({
      HttpClientError: () => Effect.succeed(""),
      ResponseBodyTooLargeError: () => Effect.succeed(""),
      TimeoutError: () => Effect.succeed(""),
    }),
  );

  const address = z.ipv4().safeParse(body.trim());

  return address.success ? address.data : null;
});

/** The IPv4 addresses `hostname` resolves to, an empty list when it has none, or `null` after printing why the lookup failed. */
const addressesOf = Effect.fn(function* (hostname: string) {
  const dns = yield* Dns.Dns;

  return yield* dns.resolve(hostname, "A").pipe(
    Effect.map((records) => records.map(({ address }) => NetAddress.formatIp(address))),
    Effect.catchTag("DnsError", ({ reason }) =>
      reason === "NotFound"
        ? Effect.succeed<string[]>([])
        : Effect.as(
            Console.log(
              `\nCould not look up ${hostname} (${reason}). Check the hostname and this machine's DNS settings, then check again.`,
            ),
            null,
          ),
    ),
  );
});

const waitForARecord = Effect.fn(function* (hostname: string) {
  for (;;) {
    const ip = yield* publicIpv4;
    const addresses = yield* addressesOf(hostname);

    if (ip && addresses?.includes(ip)) return;

    if (addresses) {
      yield* Console.log(`
${hostname} resolves to ${addresses.join(", ") || "nothing"}, and this machine's public IPv4
address is ${ip ?? "unknown"}. Add an A record for ${hostname} pointing at this machine at your
DNS provider. Caddy needs it to get the HTTPS certificate. DNS changes can take a few minutes.`);
    }

    const answer = yield* Prompt.String({
      message: 'Press Enter to check again, or type "continue" if the record is right',
    });

    if (answer.trim().toLowerCase() === "continue") return;
  }
});

function waitForHttps(appUrl: string) {
  return fetchStatus(new URL("/health", appUrl)).pipe(
    Effect.map(({ ok }) => ok),
    Effect.catchTag("HttpRequestError", () => Effect.succeed(false)),
    Effect.repeat({ schedule: Schedule.spaced(HTTPS_POLL_INTERVAL), until: (ok) => ok }),
    Effect.timeoutOrElse({
      duration: HTTPS_TIMEOUT,
      orElse: () =>
        Effect.fail(
          new StartupTimeoutError({
            operation: "waitForHttps",
            reason: "TimedOut",
            appUrl,
            message: `${appUrl} did not answer over HTTPS within five minutes. Run sudo huia logs --no-follow to see why, then run sudo huia setup start again.`,
          }),
        ),
    }),
  );
}

/**
 * Configures and starts the `huia` and site-proxy containers, then waits up to five minutes for `/health` to respond over HTTPS.
 *
 * @returns Nothing on success, or a `DeployCliError` when the site does not answer in time, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export const startStep = Effect.gen(function* () {
  const { appUrl, mode, convexUrl, convexSiteUrl, authProxySecret, release } = yield* Effect.all({
    appUrl: requireSetting("HUIA_APP_URL"),
    mode: siteMode(),
    convexUrl: requireSetting("CONVEX_URL"),
    convexSiteUrl: requireSetting("CONVEX_SITE_URL"),
    authProxySecret: requireSetting("AUTH_PROXY_SECRET"),
    release: readRelease(),
  });

  if (!URL.canParse(appUrl)) {
    return yield* new SettingInvalidError({
      operation: "startStep",
      reason: "InvalidUrl",
      setting: "HUIA_APP_URL",
      value: appUrl,
      message: `HUIA_APP_URL ${appUrl} is not a URL. Run huia setup site to save it again.`,
    });
  }

  const site = new URL(appUrl);

  yield* writeServiceFiles("huia");
  yield* updateServiceEnv("huia", {
    HUIA_IMAGE: IMAGE,
    HUIA_TAG: release.ref,
    VITE_APP_URL: appUrl,
    VITE_CONVEX_URL: convexUrl,
    VITE_CONVEX_SITE_URL: convexSiteUrl,
    HUIA_AUTH_PROXY_SECRET: authProxySecret,
  });

  if (mode === "caddy") yield* waitForARecord(site.hostname);

  const docker = yield* Docker;

  yield* docker.composeUp("huia");
  yield* docker.composeUp(mode);
  yield* Console.log(`Waiting for ${appUrl} to answer over HTTPS…`);
  yield* waitForHttps(appUrl);
  yield* Console.log(`Huia is live at ${appUrl}. Sign in at ${appUrl}/login`);
});
