/// <reference types="node" />
import { createTunnel } from "../cloudflare.ts";
import { removeService, writeServiceFiles } from "../docker.ts";
import { ask, askRequired, askSecret } from "../prompt.ts";
import { readSetting, updateServiceEnv, updateSettings, type SiteMode } from "../settings.ts";

const HOSTNAME =
  /^(?=.{1,253}$)[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)+$/;

const CLOUDFLARE_TOKEN_URL = "https://dash.cloudflare.com/profile/api-tokens";

async function askHostname(): Promise<string> {
  for (;;) {
    const answer = (await askRequired("Hostname for Huia, for example events.example.org"))
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");

    if (HOSTNAME.test(answer)) return answer;

    console.log(`${answer} is not a hostname. Enter just the name, without a path.`);
  }
}

async function askSiteMode(): Promise<SiteMode> {
  console.log(`
How will people reach this server?

  1. A domain whose A record points at this machine. Caddy listens on ports 80 and 443
     and gets the HTTPS certificate.
  2. A Cloudflare Tunnel, for a machine with no open inbound ports. The hostname must be
     on a zone in your Cloudflare account.
`);

  return (await ask("Choose 1 or 2", "1")) === "2" ? "cloudflared" : "caddy";
}

async function setUpTunnel(hostname: string): Promise<void> {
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

    try {
      const tunnelToken = await createTunnel(apiToken, hostname);
      updateServiceEnv("cloudflared", { TUNNEL_TOKEN: tunnelToken });
      writeServiceFiles("cloudflared");
      console.log(`Created a tunnel for ${hostname}.`);

      return;
    } catch (cause) {
      console.log(cause instanceof Error ? cause.message : String(cause));
    }
  }
}

/** Prompts for the site exposure mode and hostname, writes the active proxy service files, and saves `HUIA_SITE` and `HUIA_APP_URL`. */
export async function siteStep(): Promise<void> {
  const mode = await askSiteMode();
  const hostname = await askHostname();
  const appUrl = `https://${hostname}`;
  const previousUrl = readSetting("HUIA_APP_URL");
  const previousMode = readSetting("HUIA_SITE");

  if (mode === "cloudflared") {
    await setUpTunnel(hostname);
    await removeService("caddy");
  } else {
    updateServiceEnv("caddy", { HUIA_DOMAIN: hostname });
    writeServiceFiles("caddy");
    await removeService("cloudflared");
  }

  updateSettings({ HUIA_SITE: mode, HUIA_APP_URL: appUrl });

  if (previousUrl && previousUrl !== appUrl) {
    console.log(
      `The address changed from ${previousUrl}. Run sudo huia setup backend, then sudo huia setup start.`,
    );
  } else if (previousMode && previousMode !== mode) {
    console.log("The site is offline until you run: sudo huia setup start");
  }
}
