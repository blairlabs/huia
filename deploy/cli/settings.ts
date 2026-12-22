import { Effect, Path } from "effect";
import { readDotenv, updateDotenv } from "./dotenv.ts";
import type { EnvChanges } from "./dotenv.ts";
import { SettingInvalidError, SettingMissingError } from "./errors.ts";
import { SETTINGS_FILE, serviceDir } from "./paths.ts";
import type { Service } from "./paths.ts";

/** Ingress proxy mode governing whether public traffic terminates at Caddy or a Cloudflare Tunnel. */
export type SiteMode = "caddy" | "cloudflared";

/**
 * Merges `changes` into the root `SETTINGS_FILE`, deleting keys mapped to `undefined`.
 *
 * @returns Nothing on success, `FileAccessError` when the settings file cannot be read or written, or `DotenvValueError` when a value cannot be saved.
 */
export function updateSettings(changes: EnvChanges) {
  return updateDotenv(SETTINGS_FILE, changes);
}

/**
 * Reads setting `name` from `SETTINGS_FILE`, returning `undefined` when missing.
 *
 * @returns The setting value, `undefined` when it is not set, or `FileAccessError` when the settings file cannot be read.
 */
export function readSetting(name: string) {
  return Effect.map(readDotenv(SETTINGS_FILE), (values) => values.get(name));
}

/**
 * Reads a non-empty setting `name` from `SETTINGS_FILE`, failing if unset or empty.
 *
 * @returns The non-empty value, `SettingMissingError` when it is unset or empty, or `FileAccessError` when the settings file cannot be read.
 */
export const requireSetting = Effect.fn(function* (name: string) {
  const value = yield* readSetting(name);

  if (value) return value;

  return yield* new SettingMissingError({
    operation: "requireSetting",
    reason: "MissingOrEmpty",
    setting: name,
    file: SETTINGS_FILE,
    message: `${name} is missing from ${SETTINGS_FILE}. Run huia setup.`,
  });
});

/**
 * Reads and validates `HUIA_SITE` from `SETTINGS_FILE` as `"caddy"` or `"cloudflared"`.
 *
 * @returns The site mode, `SettingInvalidError` when `HUIA_SITE` is neither mode, `SettingMissingError` when it is unset, or `FileAccessError` when the settings file cannot be read.
 */
export const siteMode = Effect.fn(function* () {
  const mode = yield* requireSetting("HUIA_SITE");

  if (mode === "caddy" || mode === "cloudflared") return mode;

  return yield* new SettingInvalidError({
    operation: "siteMode",
    reason: "UnknownValue",
    setting: "HUIA_SITE",
    value: mode,
    message: `Unknown HUIA_SITE ${mode}. Run huia setup site to choose caddy or cloudflared.`,
  });
});

/**
 * Merges `changes` into a managed service's `.env` file under `serviceDir(service)`.
 *
 * @returns Nothing on success, `FileAccessError` when the service `.env` cannot be read or written, or `DotenvValueError` when a value cannot be saved.
 */
export const updateServiceEnv = Effect.fn(function* (service: Service, changes: EnvChanges) {
  const path = yield* Path.Path;

  yield* updateDotenv(path.join(serviceDir(service), ".env"), changes);
});
