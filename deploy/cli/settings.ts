/// <reference types="node" />
import path from "node:path";
import { Result } from "effect";
import { liftResult } from "./lift.ts";
import { readDotenv, updateDotenv } from "./dotenv.ts";
import type { EnvChanges } from "./dotenv.ts";
import { SettingInvalidError, SettingMissingError } from "./errors.ts";
import type { DotenvValueError, FileAccessError } from "./errors.ts";
import { SETTINGS_FILE, serviceDir } from "./paths.ts";
import type { Service } from "./paths.ts";

/** Ingress proxy mode governing whether public traffic terminates at Caddy or a Cloudflare Tunnel. */
export type SiteMode = "caddy" | "cloudflared";

function updateSettingsResult(
  changes: EnvChanges,
): Result.Result<void, FileAccessError | DotenvValueError> {
  return updateDotenv(SETTINGS_FILE, changes);
}

function readSettingResult(name: string): Result.Result<string | undefined, FileAccessError> {
  return Result.map(readDotenv(SETTINGS_FILE), (values) => values.get(name));
}

function requireSettingResult(
  name: string,
): Result.Result<string, FileAccessError | SettingMissingError> {
  return Result.flatMap(readSettingResult(name), (value) =>
    value
      ? Result.succeed(value)
      : Result.fail(
          new SettingMissingError({
            operation: "requireSetting",
            reason: "MissingOrEmpty",
            name,
            file: SETTINGS_FILE,
            message: `${name} is missing from ${SETTINGS_FILE}. Run huia setup.`,
          }),
        ),
  );
}

function siteModeResult(): Result.Result<
  SiteMode,
  FileAccessError | SettingMissingError | SettingInvalidError
> {
  return Result.flatMap(requireSettingResult("HUIA_SITE"), (mode) =>
    mode === "caddy" || mode === "cloudflared"
      ? Result.succeed(mode)
      : Result.fail(
          new SettingInvalidError({
            operation: "siteMode",
            reason: "UnknownValue",
            name: "HUIA_SITE",
            value: mode,
            message: `Unknown HUIA_SITE ${mode}. Run huia setup site to choose caddy or cloudflared.`,
          }),
        ),
  );
}

function updateServiceEnvResult(
  service: Service,
  changes: EnvChanges,
): Result.Result<void, FileAccessError | DotenvValueError> {
  return updateDotenv(path.join(serviceDir(service), ".env"), changes);
}

/**
 * Merges `changes` into the root `SETTINGS_FILE`, deleting keys mapped to `undefined`.
 *
 * @returns Nothing on success, `FileAccessError` when the settings file cannot be read or written, or `DotenvValueError` when a value cannot be saved.
 */
export const updateSettings = liftResult(updateSettingsResult);

/**
 * Reads setting `name` from `SETTINGS_FILE`, returning `undefined` when missing.
 *
 * @returns The setting value, `undefined` when it is not set, or `FileAccessError` when the settings file cannot be read.
 */
export const readSetting = liftResult(readSettingResult);

/**
 * Reads a non-empty setting `name` from `SETTINGS_FILE`, failing if unset or empty.
 *
 * @returns The non-empty value, `SettingMissingError` when it is unset or empty, or `FileAccessError` when the settings file cannot be read.
 */
export const requireSetting = liftResult(requireSettingResult);

/**
 * Reads and validates `HUIA_SITE` from `SETTINGS_FILE` as `"caddy"` or `"cloudflared"`.
 *
 * @returns The site mode, `SettingInvalidError` when `HUIA_SITE` is neither mode, `SettingMissingError` when it is unset, or `FileAccessError` when the settings file cannot be read.
 */
export const siteMode = liftResult(siteModeResult);

/**
 * Merges `changes` into a managed service's `.env` file under `serviceDir(service)`.
 *
 * @returns Nothing on success, `FileAccessError` when the service `.env` cannot be read or written, or `DotenvValueError` when a value cannot be saved.
 */
export const updateServiceEnv = liftResult(updateServiceEnvResult);
