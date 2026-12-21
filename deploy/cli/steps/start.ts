/// <reference types="node" />
import { resolve4 } from "node:dns/promises";
import { Console, Effect, Result, Schedule } from "effect";
import { Prompt } from "effect/cli";
import { HttpClient, HttpClientResponse } from "effect/http";
import { z } from "zod";
import { readCappedText } from "../../../convex/lib/outboundHttp.ts";
import { Docker, writeServiceFiles } from "../docker.ts";
import {
  DnsLookupError,
  SettingInvalidError,
  StartupTimeoutError,
  systemErrorCode,
} from "../errors.ts";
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

/**
 * Looks up the IPv4 addresses of `hostname`; a name with no address is an empty list.
 *
 * @returns The addresses, an empty list when the name does not exist or has no A record, or `DnsLookupError` when the resolver itself fails (timeout, refusal, server failure).
 */
export async function addressesOf(
  hostname: string,
  resolver: (hostname: string) => Promise<string[]> = resolve4,
): Promise<Result.Result<string[], DnsLookupError>> {
  try {
    return Result.succeed(await resolver(hostname));
  } catch (cause) {
    const code = systemErrorCode(cause);

    if (code === "ENOTFOUND" || code === "ENODATA") return Result.succeed([]);

    if (code === undefined) throw cause;

    return Result.fail(
      new DnsLookupError({
        operation: "resolve4",
        reason: "ResolverFailed",
        hostname,
        code,
        message: `Could not look up ${hostname} because the DNS resolver failed (${code}). Check this machine's DNS settings, then check again.`,
        cause,
      }),
    );
  }
}

const waitForARecord = Effect.fn(function* (hostname: string) {
  for (;;) {
    const ip = yield* publicIpv4;
    const lookup = yield* Effect.promise(async () => await addressesOf(hostname));

    if (Result.isSuccess(lookup) && ip && lookup.success.includes(ip)) return;

    if (Result.isFailure(lookup)) {
      yield* Console.log(`\n${lookup.failure.message}`);
    } else {
      yield* Console.log(`
${hostname} resolves to ${lookup.success.join(", ") || "nothing"}, and this machine's public IPv4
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
  return Effect.result(fetchStatus(new URL("/health", appUrl))).pipe(
    Effect.repeat({
      schedule: Schedule.spaced(HTTPS_POLL_INTERVAL),
      until: (health) => Result.isSuccess(health) && health.success.ok,
    }),
    Effect.timeoutOrElse({
      duration: HTTPS_TIMEOUT,
      orElse: () =>
        Effect.fail(
          new StartupTimeoutError({
            operation: "waitForHttps",
            reason: "TimedOut",
            appUrl,
            message: `${appUrl} did not answer over HTTPS within five minutes. See: huia logs`,
          }),
        ),
    }),
  );
}

/**
 * Configures and starts the `huia` and site-proxy containers, then waits up to five minutes for `/health` to respond over HTTPS.
 *
 * @returns Nothing on success, or a `DeployCliError` when a command fails, or a setting or file the step needs is missing or cannot be read or written.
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
    return yield* Effect.fail(
      new SettingInvalidError({
        operation: "startStep",
        reason: "InvalidUrl",
        name: "HUIA_APP_URL",
        value: appUrl,
        message: `HUIA_APP_URL ${appUrl} is not a URL. Run huia setup site to save it again.`,
      }),
    );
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
