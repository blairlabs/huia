/// <reference types="node" />
import path from "node:path";

/** Container image repository for Huia releases, overridden by `HUIA_IMAGE`. */
export const IMAGE = process.env.HUIA_IMAGE ?? "ghcr.io/blairlabs/huia";

/** Host root directory storing settings, release state, and service definitions, overridden by `HUIA_ROOT`. */
export const HUIA_ROOT = process.env.HUIA_ROOT ?? "/srv/huia";

/** Absolute path to the Huia application checkout containing `deploy/` and `node_modules`. */
export const APP_DIR = path.resolve(import.meta.dirname, "../..");

/** Directory under `APP_DIR` holding per-service Docker Compose and Caddy templates. */
export const TEMPLATE_DIR = path.join(APP_DIR, "deploy");

/** Path to the root deployment `.env` settings file under `HUIA_ROOT`. */
export const SETTINGS_FILE = path.join(HUIA_ROOT, ".env");

/** Path to the line-delimited setup progress file under `HUIA_ROOT`. */
export const PROGRESS_FILE = path.join(HUIA_ROOT, "progress");

/** Path to the file under `HUIA_ROOT` pinning the active release tag and digest. */
export const RELEASE_FILE = path.join(HUIA_ROOT, "release");

/** Path to the file under `HUIA_ROOT` that `ServerLock` locks, naming the last command that locked it and its container. */
export const LOCK_FILE = path.join(HUIA_ROOT, "lock");

/** Ordered tuple of managed Docker Compose service names. */
export const SERVICES = ["huia", "caddy", "cloudflared"] as const;

/** Name of a managed Docker Compose service in `SERVICES`. */
export type Service = (typeof SERVICES)[number];

/** Returns the directory path under `HUIA_ROOT` for `service`. */
export function serviceDir(service: Service): string {
  return path.join(HUIA_ROOT, service);
}
