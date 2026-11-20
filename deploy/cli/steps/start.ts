/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve4 } from "node:dns/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { composeUp, writeServiceFiles } from "../docker.ts";
import { RELEASE_FILE } from "../paths.ts";
import { waitForEnter } from "../prompt.ts";
import { requireSetting, siteMode, updateServiceEnv } from "../settings.ts";

const HTTPS_TIMEOUT_MS = 5 * 60 * 1000;

export function readRelease(): string {
  return readFileSync(RELEASE_FILE, "utf8").trim();
}

async function publicIpv4(): Promise<string> {
  const response = await fetch("https://api.ipify.org");

  return (await response.text()).trim();
}

async function addressesOf(hostname: string): Promise<string[]> {
  try {
    return await resolve4(hostname);
  } catch {
    return [];
  }
}

async function waitForARecord(hostname: string): Promise<void> {
  const ip = await publicIpv4();

  for (;;) {
    const addresses = await addressesOf(hostname);

    if (addresses.includes(ip)) return;

    console.log(`
${hostname} resolves to ${addresses.join(", ") || "nothing"}, not this machine (${ip}).
Add an A record for ${hostname} pointing at ${ip} at your DNS provider. Caddy needs it
to get the HTTPS certificate. DNS changes can take a few minutes to show up.`);
    await waitForEnter("When the record is in place,");
  }
}

async function waitForHttps(appUrl: string): Promise<void> {
  const deadline = Date.now() + HTTPS_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const healthy = await fetch(new URL("/healthz", appUrl), {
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

export async function startStep(): Promise<void> {
  const appUrl = requireSetting("HUIA_APP_URL");
  const mode = siteMode();

  writeServiceFiles("huia");
  updateServiceEnv("huia", {
    HUIA_TAG: readRelease(),
    VITE_APP_URL: appUrl,
    VITE_CONVEX_URL: requireSetting("CONVEX_URL"),
    VITE_CONVEX_SITE_URL: requireSetting("CONVEX_SITE_URL"),
  });

  if (mode === "caddy") await waitForARecord(new URL(appUrl).hostname);

  await composeUp("huia");
  await composeUp(mode);
  console.log(`Waiting for ${appUrl} to answer over HTTPS…`);
  await waitForHttps(appUrl);
  console.log(`Huia is live at ${appUrl}. Sign in at ${appUrl}/login`);
}
