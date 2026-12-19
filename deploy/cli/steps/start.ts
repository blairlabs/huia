/// <reference types="node" />
import { resolve4 } from "node:dns/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { Result } from "effect";
import { z } from "zod";
import { composeUp, writeServiceFiles } from "../docker.ts";
import type { DeployCliError, PromptInputEndedError } from "../errors.ts";
import { IMAGE } from "../paths.ts";
import { readRelease } from "../release.ts";
import { ask } from "../prompt.ts";
import { requireSetting, siteMode, updateServiceEnv } from "../settings.ts";

const HTTPS_TIMEOUT_MS = 5 * 60 * 1000;

async function publicIpv4(): Promise<string | null> {
  const body = await fetch("https://api.ipify.org", { signal: AbortSignal.timeout(10_000) }).then(
    async (response) => (response.ok ? (await response.text()).trim() : ""),
    () => "",
  );

  return z.ipv4().safeParse(body).success ? body : null;
}

async function addressesOf(hostname: string): Promise<string[]> {
  try {
    return await resolve4(hostname);
  } catch {
    return [];
  }
}

async function waitForARecord(
  hostname: string,
): Promise<Result.Result<void, PromptInputEndedError>> {
  for (;;) {
    const ip = await publicIpv4();
    const addresses = await addressesOf(hostname);

    if (ip && addresses.includes(ip)) return Result.void;

    console.log(`
${hostname} resolves to ${addresses.join(", ") || "nothing"}, and this machine's public IPv4
address is ${ip ?? "unknown"}. Add an A record for ${hostname} pointing at this machine at your
DNS provider. Caddy needs it to get the HTTPS certificate. DNS changes can take a few minutes.`);

    const answer = await ask(
      'Press Enter to check again, or type "continue" if the record is right',
    );

    if (Result.isFailure(answer)) return Result.fail(answer.failure);

    if (answer.success.toLowerCase() === "continue") return Result.void;
  }
}

async function waitForHttps(appUrl: string): Promise<void> {
  const deadline = Date.now() + HTTPS_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const healthy = await fetch(new URL("/health", appUrl), {
      signal: AbortSignal.timeout(10_000),
    }).then(
      (response) => response.ok,
      () => false,
    );

    if (healthy) return;

    await sleep(5000);
  }

  throw new Error(`${appUrl} did not answer over HTTPS within five minutes. See: huia logs`);
}

/**
 * Configures and starts the `huia` and site-proxy containers, then waits up to five minutes for `/health` to respond over HTTPS.
 *
 * @returns Nothing on success, or a `DeployCliError` when input ends, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export async function startStep(): Promise<Result.Result<void, DeployCliError>> {
  const settings = Result.all({
    appUrl: requireSetting("HUIA_APP_URL"),
    mode: siteMode(),
    convexUrl: requireSetting("CONVEX_URL"),
    convexSiteUrl: requireSetting("CONVEX_SITE_URL"),
    authProxySecret: requireSetting("AUTH_PROXY_SECRET"),
    release: readRelease(),
  });

  if (Result.isFailure(settings)) return Result.fail(settings.failure);

  const { appUrl, mode, convexUrl, convexSiteUrl, authProxySecret, release } = settings.success;

  const written = writeServiceFiles("huia");

  if (Result.isFailure(written)) return written;

  const saved = updateServiceEnv("huia", {
    HUIA_IMAGE: IMAGE,
    HUIA_TAG: release.ref,
    VITE_APP_URL: appUrl,
    VITE_CONVEX_URL: convexUrl,
    VITE_CONVEX_SITE_URL: convexSiteUrl,
    HUIA_AUTH_PROXY_SECRET: authProxySecret,
  });

  if (Result.isFailure(saved)) return saved;

  if (mode === "caddy") {
    const recorded = await waitForARecord(new URL(appUrl).hostname);

    if (Result.isFailure(recorded)) return recorded;
  }

  const huiaUp = await composeUp("huia");

  if (Result.isFailure(huiaUp)) return Result.fail(huiaUp.failure);

  const proxyUp = await composeUp(mode);

  if (Result.isFailure(proxyUp)) return Result.fail(proxyUp.failure);

  console.log(`Waiting for ${appUrl} to answer over HTTPS…`);
  await waitForHttps(appUrl);
  console.log(`Huia is live at ${appUrl}. Sign in at ${appUrl}/login`);

  return Result.void;
}
