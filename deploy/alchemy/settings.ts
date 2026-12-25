import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Provider from "alchemy/Provider";
import { Config, Effect, Option, Redacted } from "effect";
import { z } from "zod";
import { MIN_AUTH_SECRET_LENGTH, isHeaderNameToken } from "../../shared/auth.ts";
import type { AuthSecretName } from "./auth-secrets.ts";
import { SiteSettingsError } from "./errors.ts";

const STAGE = /^(?=.{1,40}$)[a-z\d]+(?:-[a-z\d]+)*$/;

const DOMAIN =
  /^(?=.{4,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+(?:[a-z]{2,63}|xn--[a-z\d-]{0,58}[a-z\d])$/;

/** Huia does not need this setting, but Alchemy uses it instead of asking Cloudflare when it is set. */
const WORKERS_DEV_SETTING = "CLOUDFLARE_WORKERS_SUBDOMAIN";

/**
 * Names a stage's Convex project and Worker, so that several stages fit in the same accounts.
 *
 * @returns The name, or `SiteSettingsError` when the stage cannot be part of a web address.
 */
export function siteName(stage: string): Effect.Effect<string, SiteSettingsError> {
  return STAGE.test(stage)
    ? Effect.succeed(`huia-${stage}`)
    : Effect.fail(
        new SiteSettingsError({
          operation: "nameSite",
          reason: "InvalidStage",
          message: `The stage "${stage}" cannot be part of the site's address. Use up to 40 lowercase letters, digits and single hyphens, such as --stage production.`,
        }),
      );
}

/**
 * Reads `HUIA_DOMAIN`, the site's own hostname. Cloudflare can attach it only when it is in a zone
 * on the deploying account.
 *
 * @returns The hostname, `undefined` when it is empty, `ConfigError`, or `SiteSettingsError` when it is not a hostname.
 */
export const readDomain = Effect.gen(function* () {
  const setting = yield* Config.String("HUIA_DOMAIN").pipe(Config.withDefault(""));
  const domain = setting.trim().toLowerCase();

  if (domain === "") return undefined;

  if (!DOMAIN.test(domain)) {
    return yield* new SiteSettingsError({
      operation: "readDomain",
      reason: "InvalidDomain",
      message: `HUIA_DOMAIN is "${setting}", which is not a hostname. Use a name in one of this Cloudflare account's zones, such as events.example.org, without https:// or a path.`,
    });
  }

  return domain;
});

function isHttpUrl(text: string): boolean {
  return z.url({ protocol: /^https?$/ }).safeParse(text).success;
}

/**
 * Reads `VITE_SENTRY_DSN`, which turns on browser error reporting. It is checked here because the
 * Worker refuses to start with one that is not a URL.
 *
 * @returns The DSN, `undefined` when it is empty, `ConfigError`, or `SiteSettingsError` when it is not a URL.
 */
export const readSentryDsn = Effect.gen(function* () {
  const setting = yield* Config.String("VITE_SENTRY_DSN").pipe(Config.withDefault(""));
  const dsn = setting.trim();

  if (dsn === "") return undefined;

  if (!isHttpUrl(dsn)) {
    return yield* new SiteSettingsError({
      operation: "readSentryDsn",
      reason: "InvalidSentryDsn",
      message:
        "VITE_SENTRY_DSN is not a URL. Paste the DSN from your Sentry project, or remove it to leave error reporting off.",
    });
  }

  return dsn;
});

/**
 * Reads `HUIA_OTLP_TRACES_URL`, the OTLP/HTTP endpoint the Worker sends its traces to.
 *
 * @returns The endpoint, `undefined` when it is empty, `ConfigError`, or `SiteSettingsError` when it is not a URL.
 */
export const readOtlpTracesUrl = Effect.gen(function* () {
  const setting = yield* Config.String("HUIA_OTLP_TRACES_URL").pipe(Config.withDefault(""));
  const url = setting.trim();

  if (url === "") return undefined;

  if (!isHttpUrl(url)) {
    return yield* new SiteSettingsError({
      operation: "readOtlpTracesUrl",
      reason: "InvalidOtlpTracesUrl",
      message:
        "HUIA_OTLP_TRACES_URL is not a URL. Use your collector's OTLP/HTTP traces endpoint, such as https://otel.example.org/v1/traces, or remove it to leave tracing off.",
    });
  }

  return url;
});

/**
 * Asks Cloudflare for the account's `workers.dev` name, without changing anything.
 *
 * @returns The name, `ConfigError`, or `SiteSettingsError` when the account has none, or a setting that Alchemy would believe instead is wrong.
 */
export const readWorkersDevName = Effect.gen(function* () {
  const provider = yield* Provider.findProvider(Cloudflare.Workers.Subdomain);
  const [account] = yield* provider.list().pipe(Effect.orDie);

  if (account === undefined) {
    return yield* new SiteSettingsError({
      operation: "readWorkersDevName",
      reason: "NoWorkersDevName",
      message:
        "This Cloudflare account has no workers.dev name yet, so the site would have no address. Open Workers & Pages in the Cloudflare dashboard to choose one, then deploy again.",
    });
  }

  const setting = yield* Config.String(WORKERS_DEV_SETTING).pipe(Config.withDefault(""));
  const configured = setting.trim();

  if (configured !== "" && configured !== account.subdomain) {
    return yield* new SiteSettingsError({
      operation: "readWorkersDevName",
      reason: "WrongWorkersDevName",
      message: `${WORKERS_DEV_SETTING} is set, but it is not this Cloudflare account's workers.dev name, ${account.subdomain}. Remove the setting, then deploy again.`,
    });
  }

  return account.subdomain;
});

/** Reads an optional setting, treating an empty one as unset. */
function optionalSetting(name: string) {
  return Config.option(Config.Redacted(name)).pipe(
    Config.map(Option.filter((value) => Redacted.value(value).trim() !== "")),
    Config.map(Option.getOrUndefined),
  );
}

/** Convex variables whose values are settings of the same name: email, single sign-on and Stripe. */
const BACKEND_SETTINGS = [
  "RESEND_API_KEY",
  "EMAIL_FROM",
  "RESEND_WEBHOOK_SECRET",
  "OIDC_ISSUER",
  "OIDC_CLIENT_ID",
  "OIDC_CLIENT_SECRET",
  "OIDC_NAME",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
] as const;

/**
 * Reads the settings that become Convex variables. A deploy sets each one that has a value, and
 * removes one it set earlier whose setting is gone.
 *
 * @returns The settings that have a value, by name, or `ConfigError`.
 */
export const readBackendSettings = Effect.gen(function* () {
  const settings: [string, Redacted.Redacted][] = [];

  for (const name of BACKEND_SETTINGS) {
    const value = yield* optionalSetting(name);

    if (value !== undefined) settings.push([name, value]);
  }

  return Object.fromEntries(settings);
});

/**
 * Reads an auth secret from the settings. It is checked here because a site cannot change its
 * secrets once it has them.
 *
 * @returns The secret, `undefined` when it is empty, `ConfigError`, or `SiteSettingsError` when Huia would refuse to run with it.
 */
export const readAuthSecret = Effect.fnUntraced(function* (name: AuthSecretName) {
  const secret = yield* optionalSetting(name);

  if (secret === undefined) return undefined;

  const value = Redacted.value(secret);

  if (value.length < MIN_AUTH_SECRET_LENGTH) {
    return yield* new SiteSettingsError({
      operation: "readAuthSecret",
      reason: "WeakSecret",
      message: `${name} has fewer than ${MIN_AUTH_SECRET_LENGTH} characters. Remove it to have one generated, or use the output of openssl rand -hex 32.`,
    });
  }

  if (name === "AUTH_PROXY_SECRET" && !isHeaderNameToken(value)) {
    return yield* new SiteSettingsError({
      operation: "readAuthSecret",
      reason: "InvalidCharacters",
      message: `${name} has characters an HTTP header name cannot carry. Remove it to have one generated, or use the output of openssl rand -hex 32.`,
    });
  }

  return secret;
});
