import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Provider from "alchemy/Provider";
import { Config, Effect, Option, Redacted } from "effect";
import { MIN_AUTH_SECRET_LENGTH, isHeaderNameToken } from "../../shared/auth.ts";
import type { AuthSecretName } from "./auth-secrets.ts";
import { SiteSettingsError } from "./errors.ts";

const STAGE = /^(?=.{1,40}$)[a-z\d]+(?:-[a-z\d]+)*$/;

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
export function optionalSetting(name: string) {
  return Config.option(Config.Redacted(name)).pipe(
    Config.map(Option.filter((value) => Redacted.value(value).trim() !== "")),
    Config.map(Option.getOrUndefined),
  );
}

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
