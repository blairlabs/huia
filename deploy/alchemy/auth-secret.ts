import { randomBytes } from "node:crypto";
import { isResolved, Resource } from "alchemy";
import * as Provider from "alchemy/Provider";
import { Effect, Redacted } from "effect";
import { listVariablesAsTeam } from "./convex-requests.ts";
import { AuthSecretError } from "./errors.ts";

type AuthSecretProps = {
  /** The Convex variable that holds the secret. */
  readonly variable: "BETTER_AUTH_SECRET" | "AUTH_PROXY_SECRET";
  /** The value from the deployer's settings, to use instead of a generated one. */
  readonly supplied: Redacted.Redacted | undefined;
  /** The deployment that uses the secret, which must exist first. */
  readonly deploymentUrl: string;
};

type AuthSecretResource = Resource<
  "Huia.AuthSecret",
  AuthSecretProps,
  { readonly text: Redacted.Redacted }
>;

/**
 * A secret that is supplied or generated once, and then never changes. A deploy that would give a
 * running site a different one is refused.
 */
export const AuthSecret = Resource<AuthSecretResource>("Huia.AuthSecret");

/**
 * Decides a secret's value. The one on Convex is what the site uses, so it wins over Alchemy's saved
 * copy, which a lost state store or a change in the dashboard leaves behind.
 *
 * @returns The supplied or saved secret, `undefined` when one must be generated, or `AuthSecretError` when a deploy would change the site's own.
 */
const keepSiteSecret = Effect.fnUntraced(function* (
  { variable, supplied, deploymentUrl }: AuthSecretProps,
  saved: Redacted.Redacted | undefined,
) {
  const live = (yield* listVariablesAsTeam(deploymentUrl))[variable];
  const wanted = supplied ?? saved;
  const value = wanted && Redacted.value(wanted);

  if (live && live !== value) {
    return yield* new AuthSecretError({
      operation: "keepSiteSecret",
      reason: "DiffersFromConvex",
      variable,
      message: `This site already has a ${variable} on Convex, and this deploy would replace it with another, which would break sign-in. Copy the value from the Convex dashboard into ${variable} in .env, then deploy again.`,
    });
  }

  if (!live && saved && Redacted.value(saved) !== value) {
    return yield* new AuthSecretError({
      operation: "keepSiteSecret",
      reason: "DiffersFromSaved",
      variable,
      message: `${variable} in your settings is not the one this site was set up with, and a site cannot change it. Remove it from your settings, then deploy again.`,
    });
  }

  return wanted;
});

/** Lifecycle of `AuthSecret`. Each plan and each save checks Convex first. */
export const authSecretProviderLayer = Provider.succeed(AuthSecret, {
  diff: Effect.fnUntraced(function* ({ news, output }) {
    if (output === undefined || !isResolved(news)) return undefined;

    const kept = yield* keepSiteSecret(news, output.text);
    const unchanged = kept && Redacted.value(kept) === Redacted.value(output.text);

    return { action: unchanged ? "noop" : "update" } as const;
  }),
  reconcile: Effect.fnUntraced(function* ({ news, output }) {
    const kept = yield* keepSiteSecret(news, output?.text);

    return {
      text: kept ?? Redacted.make(yield* Effect.sync(() => randomBytes(32).toString("hex"))),
    };
  }),
  delete: () => Effect.void,
});
