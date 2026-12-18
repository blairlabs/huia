/// <reference types="node" />
import path from "node:path";
import { readDotenv, updateDotenv, type EnvChanges } from "./dotenv.ts";
import { SETTINGS_FILE, serviceDir, type Service } from "./paths.ts";

/** Ingress proxy mode governing whether public traffic terminates at Caddy or a Cloudflare Tunnel. */
export type SiteMode = "caddy" | "cloudflared";

/** Merges `changes` into the root `SETTINGS_FILE`, deleting keys mapped to `undefined`. */
export function updateSettings(changes: EnvChanges): void {
  updateDotenv(SETTINGS_FILE, changes);
}

/** Reads setting `name` from `SETTINGS_FILE`, returning `undefined` when missing. */
export function readSetting(name: string): string | undefined {
  return readDotenv(SETTINGS_FILE).get(name);
}

/** Reads a non-empty setting `name` from `SETTINGS_FILE`, throwing if unset or empty. */
export function requireSetting(name: string): string {
  const value = readSetting(name);

  if (!value) throw new Error(`${name} is missing from ${SETTINGS_FILE}. Run huia setup.`);

  return value;
}

/** Reads and validates `HUIA_SITE` from `SETTINGS_FILE` as `"caddy"` or `"cloudflared"`. */
export function siteMode(): SiteMode {
  const mode = requireSetting("HUIA_SITE");

  if (mode !== "caddy" && mode !== "cloudflared") throw new Error(`Unknown HUIA_SITE ${mode}`);

  return mode;
}

/** Merges `changes` into a managed service's `.env` file under `serviceDir(service)`. */
export function updateServiceEnv(service: Service, changes: EnvChanges): void {
  updateDotenv(path.join(serviceDir(service), ".env"), changes);
}
