/// <reference types="node" />
import path from "node:path";

export const IMAGE = process.env.HUIA_IMAGE ?? "ghcr.io/blairlabs/huia";

export const HUIA_ROOT = process.env.HUIA_ROOT ?? "/srv/huia";

export const APP_DIR = path.resolve(import.meta.dirname, "../..");

export const TEMPLATE_DIR = path.join(APP_DIR, "deploy");

export const SETTINGS_FILE = path.join(HUIA_ROOT, ".env");

export const PROGRESS_FILE = path.join(HUIA_ROOT, "progress");

export const RELEASE_FILE = path.join(HUIA_ROOT, "release");

export const SERVICES = ["huia", "caddy", "cloudflared"] as const;

export type Service = (typeof SERVICES)[number];

export function serviceDir(service: Service): string {
  return path.join(HUIA_ROOT, service);
}
