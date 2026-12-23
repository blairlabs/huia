import { isResolved, Resource } from "alchemy";
import * as Provider from "alchemy/Provider";
import { Effect } from "effect";
import { z } from "zod";
import {
  listVariables,
  listVariablesAsTeam,
  parseReply,
  postToDeployment,
  withShortLivedKey,
} from "./convex-requests.ts";

type SigningKeysProps = {
  readonly deploymentName: string;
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

const signingKeysSchema = z.object({
  status: z.literal("success"),
  value: z.array(z.looseObject({ id: z.string() })).min(1),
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

    const stored = hasSigningKeys(yield* listVariablesAsTeam(news.url));

    return { action: stored ? "noop" : "update" } as const;
  }),
  reconcile: Effect.fnUntraced(function* ({ news: { deploymentName, url } }) {
    yield* withShortLivedKey(
      deploymentName,
      KEY_ACTIONS,
      Effect.fnUntraced(function* (token) {
        const access = { url, token };

        if (hasSigningKeys(yield* listVariables(access))) return;

        const reply = yield* postToDeployment("readSigningKeys", access, "/api/action", {
          path: "authKeys:getLatestJwks",
          args: {},
          format: "json",
        });

        const { value } = yield* parseReply("readSigningKeys", signingKeysSchema, reply);

        yield* postToDeployment(
          "storeSigningKeys",
          access,
          "/api/v1/update_environment_variables",
          { changes: [{ name: "JWKS", value: JSON.stringify(value) }] },
        );
      }),
    );

    return { url };
  }),
  delete: () => Effect.void,
});
