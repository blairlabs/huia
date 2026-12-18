/// <reference types="node" />
import { resolve4 } from "node:dns/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { composeUp, writeServiceFiles } from "../docker.ts";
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

async function waitForARecord(hostname: string): Promise<void> {
  for (;;) {
    const ip = await publicIpv4();
    const addresses = await addressesOf(hostname);

    if (ip && addresses.includes(ip)) return;

    console.log(`
${hostname} resolves to ${addresses.join(", ") || "nothing"}, and this machine's public IPv4
address is ${ip ?? "unknown"}. Add an A record for ${hostname} pointing at this machine at your
DNS provider. Caddy needs it to get the HTTPS certificate. DNS changes can take a few minutes.`);

    const answer = await ask(
      'Press Enter to check again, or type "continue" if the record is right',
    );

    if (answer.toLowerCase() === "continue") return;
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

/** Configures and starts the `huia` and site-proxy containers, then waits up to five minutes for `/health` to respond over HTTPS. */
export async function startStep(): Promise<void> {
  const appUrl = requireSetting("HUIA_APP_URL");
  const mode = siteMode();

  writeServiceFiles("huia");
  updateServiceEnv("huia", {
    HUIA_IMAGE: IMAGE,
    HUIA_TAG: readRelease().ref,
    VITE_APP_URL: appUrl,
    VITE_CONVEX_URL: requireSetting("CONVEX_URL"),
    VITE_CONVEX_SITE_URL: requireSetting("CONVEX_SITE_URL"),
    HUIA_AUTH_PROXY_SECRET: requireSetting("AUTH_PROXY_SECRET"),
  });

  if (mode === "caddy") await waitForARecord(new URL(appUrl).hostname);

  await composeUp("huia");
  await composeUp(mode);
  console.log(`Waiting for ${appUrl} to answer over HTTPS…`);
  await waitForHttps(appUrl);
  console.log(`Huia is live at ${appUrl}. Sign in at ${appUrl}/login`);
}
