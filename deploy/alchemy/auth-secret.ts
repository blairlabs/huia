import { randomBytes } from "node:crypto";
import { isResolved, Resource } from "alchemy";
import * as Provider from "alchemy/Provider";
import { Effect, Redacted } from "effect";
import { listVariables, setVariable, teamAccess } from "./convex-requests.ts";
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
  { readonly text: Redacted.Redacted; readonly deploymentUrl: string }
>;

/**
 * A secret that is supplied or generated once, and then never changes. It stores its own variable on
 * Convex, so removing the variable means removing this resource, which its removal policy can refuse.
 *
 * Its `deploymentUrl` is for what must wait until the secret is stored.
 */
export const AuthSecret = Resource<AuthSecretResource>("Huia.AuthSecret");

/**
 * Compares a secret with the one on Convex, which is what the site uses. That one wins over Alchemy's
 * saved copy, because a lost state store or a change in the dashboard leaves them different.
 *
 * @returns The supplied or saved secret, `undefined` when one must be generated, and whether Convex has it already. Fails with `AuthSecretError` when a deploy would change the site's own, or `ConvexRequestError`.
 */
const compareWithConvex = Effect.fnUntraced(function* (
  { variable, supplied, deploymentUrl }: AuthSecretProps,
  saved: Redacted.Redacted | undefined,
) {
  const live = (yield* listVariables(yield* teamAccess(deploymentUrl)))[variable];
  const secret = supplied ?? saved;
  const text = secret && Redacted.value(secret);

  if (live && live !== text) {
    return yield* new AuthSecretError({
      operation: "compareWithConvex",
      reason: "DiffersFromConvex",
      variable,
      message: `${variable} is already set for this site on Convex, and this deploy would replace it with another, which would break sign-in. Copy the value from the Convex dashboard into ${variable} in .env, then deploy again.`,
    });
  }

  if (!live && saved && Redacted.value(saved) !== text) {
    return yield* new AuthSecretError({
      operation: "compareWithConvex",
      reason: "DiffersFromSaved",
      variable,
      message: `${variable} in your settings is not the one this site was set up with, and a site cannot change it. Remove it from your settings, then deploy again.`,
    });
  }

  return { secret, isStored: Boolean(live) };
});

/**
 * Lifecycle of `AuthSecret`. Each plan and each save checks Convex first. An update names what stays
 * the same (`stables`), so that the plan still checks the steps after it.
 */
export const authSecretProviderLayer = Provider.succeed(AuthSecret, {
  diff: Effect.fnUntraced(function* ({ news, output }) {
    if (output === undefined || !isResolved(news)) return undefined;

    const { secret, isStored } = yield* compareWithConvex(news, output.text);

    if (secret === undefined || Redacted.value(secret) !== Redacted.value(output.text)) {
      return { action: "update", stables: ["deploymentUrl"] } as const;
    }

    return isStored
      ? ({ action: "noop" } as const)
      : ({ action: "update", stables: ["text", "deploymentUrl"] } as const);
  }),
  reconcile: Effect.fnUntraced(function* ({ news, output }) {
    const { variable, deploymentUrl } = news;
    const { secret, isStored } = yield* compareWithConvex(news, output?.text);

    const text = secret ?? Redacted.make(yield* Effect.sync(() => randomBytes(32).toString("hex")));

    if (!isStored) {
      yield* setVariable(
        "storeAuthSecret",
        yield* teamAccess(deploymentUrl),
        variable,
        Redacted.value(text),
      );
    }

    return { text, deploymentUrl };
  }),
  delete: () => Effect.void,
});
