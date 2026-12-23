import { randomBytes } from "node:crypto";
import { isResolved, Resource } from "alchemy";
import * as Provider from "alchemy/Provider";
import { Effect, Redacted } from "effect";
import { listVariables, setVariables, teamAccess } from "./convex-requests.ts";
import type { ConvexDeployment } from "./convex-requests.ts";
import { AuthSecretError } from "./errors.ts";

const AUTH_SECRETS = ["BETTER_AUTH_SECRET", "AUTH_PROXY_SECRET"] as const;

/** A Convex variable that holds one of Huia's auth secrets. */
export type AuthSecretName = (typeof AUTH_SECRETS)[number];

type AuthSecretsProps = {
  /** The values from the deployer's settings, to use instead of generated ones. */
  readonly supplied: Readonly<Record<AuthSecretName, Redacted.Redacted | undefined>>;
  /** The deployment that uses the secrets, which must exist first. */
  readonly deployment: ConvexDeployment;
};

type AuthSecretsResource = Resource<
  "Huia.AuthSecrets",
  AuthSecretsProps,
  ConvexDeployment & { readonly secrets: Readonly<Record<AuthSecretName, Redacted.Redacted>> }
>;

/**
 * Huia's two auth secrets, which are supplied or generated once and then never change. This resource
 * stores them on Convex itself, so removing either means removing it, which its removal policy can refuse.
 *
 * It has the deployment's name and URL, so that what must wait for the secrets can take the whole
 * resource as its deployment. Alchemy does not wait for a single attribute that a plan already knows.
 */
export const AuthSecrets = Resource<AuthSecretsResource>("Huia.AuthSecrets");

/**
 * Decides one secret's value. The one on Convex is what the site uses, so it wins over Alchemy's saved
 * copy, because a lost state store or a change in the dashboard leaves them different.
 *
 * @returns The supplied or saved secret, `undefined` when one must be generated, or `AuthSecretError` when a deploy would change the site's own.
 */
const keepSiteSecret = Effect.fnUntraced(function* (
  variable: AuthSecretName,
  secrets: {
    readonly supplied: Redacted.Redacted | undefined;
    readonly saved: Redacted.Redacted | undefined;
    readonly live: string | undefined;
  },
) {
  const { supplied, saved, live } = secrets;
  const secret = supplied ?? saved;
  const text = secret && Redacted.value(secret);

  if (live && live !== text) {
    return yield* new AuthSecretError({
      operation: "keepSiteSecret",
      reason: "DiffersFromConvex",
      variable,
      message: `${variable} is already set for this site on Convex, and this deploy would replace it with another, which would break sign-in. Copy the value from the Convex dashboard into ${variable} in .env, then deploy again.`,
    });
  }

  if (!live && saved && Redacted.value(saved) !== text) {
    return yield* new AuthSecretError({
      operation: "keepSiteSecret",
      reason: "DiffersFromSaved",
      variable,
      message: `${variable} in your settings is not the one this site was set up with, and a site cannot change it. Remove it from your settings, then deploy again.`,
    });
  }

  return secret;
});

/** Decides both secrets and lists the ones Convex does not have yet, or fails with `AuthSecretError` or `ConvexRequestError`. */
const keepSiteSecrets = Effect.fnUntraced(function* (
  { supplied, deployment }: AuthSecretsProps,
  saved: AuthSecretsResource["Attributes"] | undefined,
) {
  const live = yield* listVariables(yield* teamAccess(deployment.url));

  const keep = (variable: AuthSecretName) =>
    keepSiteSecret(variable, {
      supplied: supplied[variable],
      saved: saved?.secrets[variable],
      live: live[variable],
    });

  return {
    kept: {
      BETTER_AUTH_SECRET: yield* keep("BETTER_AUTH_SECRET"),
      AUTH_PROXY_SECRET: yield* keep("AUTH_PROXY_SECRET"),
    },
    missing: AUTH_SECRETS.filter((variable) => !live[variable]),
  };
});

const generateSecret = Effect.sync(() => Redacted.make(randomBytes(32).toString("hex")));

/** Lifecycle of `AuthSecrets`. Each plan and each save compares both secrets with Convex before anything is written. */
export const authSecretsProviderLayer = Provider.succeed(AuthSecrets, {
  diff: Effect.fnUntraced(function* ({ news, output }) {
    if (output === undefined || !isResolved(news)) return undefined;

    const { kept, missing } = yield* keepSiteSecrets(news, output);

    const isSaved = AUTH_SECRETS.every((variable) => {
      const secret = kept[variable];

      return secret && Redacted.value(secret) === Redacted.value(output.secrets[variable]);
    });

    /** The secrets are left out of `stables`, so that the Worker, which takes one, waits for the update. */
    return isSaved && missing.length === 0
      ? ({ action: "noop" } as const)
      : ({ action: "update", stables: ["deploymentName", "url"] } as const);
  }),
  reconcile: Effect.fnUntraced(function* ({ news, output }) {
    const { deploymentName, url } = news.deployment;
    const { kept, missing } = yield* keepSiteSecrets(news, output);

    const secrets = {
      BETTER_AUTH_SECRET: kept.BETTER_AUTH_SECRET ?? (yield* generateSecret),
      AUTH_PROXY_SECRET: kept.AUTH_PROXY_SECRET ?? (yield* generateSecret),
    };

    if (missing.length > 0) {
      yield* setVariables(
        "storeAuthSecrets",
        yield* teamAccess(url),
        missing.map((name) => ({ name, value: Redacted.value(secrets[name]) })),
      );
    }

    return { deploymentName, url, secrets };
  }),
  delete: () => Effect.void,
});
