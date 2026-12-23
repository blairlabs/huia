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

/** Refuses a supplied secret that is not the one Alchemy saved. An empty setting keeps the saved one. */
function keepSaved({ variable, supplied }: AuthSecretProps, saved: Redacted.Redacted) {
  return supplied === undefined || Redacted.value(supplied) === Redacted.value(saved)
    ? Effect.void
    : Effect.fail(
        new AuthSecretError({
          operation: "keepAuthSecret",
          reason: "DiffersFromSaved",
          variable,
          message: `${variable} in your settings is not the one this site uses, and a running site cannot change it. Remove it from your settings, then deploy again.`,
        }),
      );
}

/** Lifecycle of `AuthSecret`. It checks Convex before the first save, so a lost state store cannot lead to new secrets on an old site. */
export const authSecretProviderLayer = Provider.succeed(AuthSecret, {
  diff: Effect.fnUntraced(function* ({ news, output }) {
    if (output === undefined || !isResolved(news)) return undefined;

    yield* keepSaved(news, output.text);

    return { action: "noop" } as const;
  }),
  reconcile: Effect.fnUntraced(function* ({ news, output }) {
    const { variable, supplied, deploymentUrl } = news;

    if (output !== undefined) {
      yield* keepSaved(news, output.text);

      return output;
    }

    const live = (yield* listVariablesAsTeam(deploymentUrl))[variable];

    if (live && live !== (supplied && Redacted.value(supplied))) {
      return yield* new AuthSecretError({
        operation: "keepAuthSecret",
        reason: "DiffersFromConvex",
        variable,
        message: `This site already has a ${variable} on Convex, and your settings do not have the same value. Copy it from the Convex dashboard into ${variable} in .env, then deploy again. A new value would break sign-in.`,
      });
    }

    return {
      text: supplied ?? Redacted.make(yield* Effect.sync(() => randomBytes(32).toString("hex"))),
    };
  }),
  delete: () => Effect.void,
});
