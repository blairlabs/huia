import { isResolved, Resource } from "alchemy";
import * as Provider from "alchemy/Provider";
import { Effect, Schema } from "effect";
import {
  listVariables,
  parseReply,
  runAction,
  setVariables,
  teamAccess,
  withShortLivedKey,
} from "./convex-requests.ts";
import type { ConvexDeployment } from "./convex-requests.ts";

type SigningKeysProps = {
  /** The deployment, from the auth secrets, because the keys are encrypted with one. */
  readonly deployment: ConvexDeployment;
  /** The deployment's URL, from the pushed functions, because only they can make the keys. */
  readonly url: string;
};

type SigningKeysResource = Resource<"Huia.SigningKeys", SigningKeysProps, { readonly url: string }>;

/**
 * The backend's signing keys, copied into its `JWKS` variable. Without it, Convex has to fetch them
 * over a rate-limited route. The keys exist only once the functions are pushed, so this cannot be
 * one of the push's own variables.
 *
 * Its `url` is the deployment's, for what must wait until the keys are stored.
 */
export const SigningKeys = Resource<SigningKeysResource>("Huia.SigningKeys");

const KEY_ACTIONS = [
  "deployment:env:view",
  "deployment:env:write",
  "deployment:functions:runInternalActions",
];

/** Keeps every field of a key, because the whole key is stored. */
const SigningKeysReply = Schema.Struct({
  status: Schema.Literal("success"),
  value: Schema.Array(
    Schema.StructWithRest(Schema.Struct({ id: Schema.String }), [
      Schema.Record(Schema.String, Schema.Unknown),
    ]),
  ).check(Schema.isMinLength(1)),
});

function hasSigningKeys(variables: Readonly<Record<string, string>>): boolean {
  return Boolean(variables.JWKS?.trim());
}

/**
 * Lifecycle of `SigningKeys`. Every plan looks at `JWKS`, and changes nothing when it is there. When
 * the functions are about to be pushed the URL is unresolved, so it plans an update: that check comes
 * after the push, and makes the Worker wait for both.
 */
export const signingKeysProviderLayer = Provider.succeed(SigningKeys, {
  diff: Effect.fnUntraced(function* ({ news, output }) {
    if (!isResolved(news) || news.url !== output?.url) return { action: "update" } as const;

    const stored = hasSigningKeys(yield* listVariables(yield* teamAccess(news.url)));

    return { action: stored ? "noop" : "update" } as const;
  }),
  reconcile: Effect.fnUntraced(function* ({ news: { deployment, url } }) {
    yield* withShortLivedKey(
      deployment.deploymentName,
      KEY_ACTIONS,
      Effect.fnUntraced(function* (token) {
        const access = { url, token };

        if (hasSigningKeys(yield* listVariables(access))) return;

        const reply = yield* runAction("readSigningKeys", access, "authKeys:getLatestJwks");

        const { value } = yield* parseReply("readSigningKeys", SigningKeysReply, reply);

        yield* setVariables("storeSigningKeys", access, [
          { name: "JWKS", value: JSON.stringify(value) },
        ]);
      }),
    );

    return { url };
  }),
  delete: () => Effect.void,
});
