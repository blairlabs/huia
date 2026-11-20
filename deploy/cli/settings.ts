/// <reference types="node" />
import path from "node:path";
import { readDotenv, updateDotenv, type EnvChanges } from "./dotenv.ts";
import { SETTINGS_FILE, serviceDir, type Service } from "./paths.ts";

export type SiteMode = "caddy" | "cloudflared";

export function updateSettings(changes: EnvChanges): void {
  updateDotenv(SETTINGS_FILE, changes);
}

export function readSetting(name: string): string | undefined {
  return readDotenv(SETTINGS_FILE).get(name);
}

export function requireSetting(name: string): string {
  const value = readSetting(name);

  if (!value) throw new Error(`${name} is missing from ${SETTINGS_FILE}. Run huia setup.`);

  return value;
}

export function siteMode(): SiteMode {
  const mode = requireSetting("HUIA_SITE");

  if (mode !== "caddy" && mode !== "cloudflared") throw new Error(`Unknown HUIA_SITE ${mode}`);

  return mode;
}

export function updateServiceEnv(service: Service, changes: EnvChanges): void {
  updateDotenv(path.join(serviceDir(service), ".env"), changes);
}
