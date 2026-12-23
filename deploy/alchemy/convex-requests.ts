import * as Convex from "@alchemy.run/convex";
import { Clock, Effect, Redacted, Result } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { z } from "zod";
import { shouldNeverHappen } from "../../shared/defects.ts";
import { parseJson } from "../../shared/json.ts";
import type { JsonValue } from "../../shared/json.ts";
import { ConvexRequestError } from "./errors.ts";

type Operation = ConvexRequestError["operation"];

/** What identifies a Convex deployment. */
export type ConvexDeployment = { readonly deploymentName: string; readonly url: string };

/** A Convex deployment, as its URL and a token that may use it. */
type ConvexAccess = { readonly url: string; readonly token: Redacted.Redacted };

const REQUEST_TIMEOUT = "30 seconds";

/** Convex refuses a key that expires in under 30 minutes. */
const KEY_LIFETIME_MS = 60 * 60 * 1000;

const TASKS = {
  createDeployKey: "create a short-lived deploy key",
  deleteDeployKey: "delete the short-lived deploy key",
  listVariables: "list the site's environment variables",
  readSigningKeys: "read the site's signing keys",
  storeAuthSecrets: "store the site's auth secrets",
  storeSigningKeys: "store the site's signing keys in JWKS",
} as const satisfies Record<Operation, string>;

const deployKeySchema = z.object({ deployKey: z.string().min(1) });

const variablesSchema = z.object({ environmentVariables: z.record(z.string(), z.string()) });

function unreachable(operation: Operation) {
  return () =>
    Effect.fail(
      new ConvexRequestError({
        operation,
        reason: "Unreachable",
        status: null,
        message: `Convex could not be reached to ${TASKS[operation]}. Check your connection, then deploy again.`,
      }),
    );
}

/** Sends a request to Convex and returns its JSON, or `undefined` for a reply that is not JSON. */
const send = Effect.fnUntraced(
  function* (operation: Operation, request: HttpClientRequest.HttpClientRequest) {
    const response = yield* HttpClient.execute(request);
    const text = yield* response.text;

    if (response.status !== 200) {
      return yield* new ConvexRequestError({
        operation,
        reason: "Refused",
        status: response.status,
        message: `Convex answered ${response.status} when asked to ${TASKS[operation]}. Check the Convex token in your Alchemy profile and the deployment's logs, then deploy again.`,
      });
    }

    return Result.getOrUndefined(parseJson(text));
  },
  Effect.timeout(REQUEST_TIMEOUT),
  (effect, operation) =>
    Effect.catchTags(effect, {
      HttpClientError: unreachable(operation),
      TimeoutError: unreachable(operation),
    }),
);

/**
 * Checks a reply's shape.
 *
 * @returns The parsed reply, or `ConvexRequestError` that names the operation and never quotes the reply.
 */
export function parseReply<T>(
  operation: Operation,
  schema: z.ZodType<T>,
  reply: JsonValue | undefined,
): Effect.Effect<T, ConvexRequestError> {
  const parsed = schema.safeParse(reply);

  return parsed.success
    ? Effect.succeed(parsed.data)
    : Effect.fail(
        new ConvexRequestError({
          operation,
          reason: "UnexpectedAnswer",
          status: 200,
          message: `Convex gave an unexpected answer when asked to ${TASKS[operation]}. Check the deployment's logs, then deploy again.`,
        }),
      );
}

const postToDeployment = (
  operation: Operation,
  { url, token }: ConvexAccess,
  path: string,
  body: JsonValue,
) =>
  send(
    operation,
    HttpClientRequest.post(`${url}${path}`).pipe(
      HttpClientRequest.setHeader("Authorization", `Convex ${Redacted.value(token)}`),
      HttpClientRequest.bodyJsonUnsafe(body),
    ),
  );

/**
 * Runs a Convex action without arguments.
 *
 * @returns Its reply, or `ConvexRequestError` when Convex cannot be reached or refuses.
 */
export const runAction = (operation: Operation, access: ConvexAccess, functionPath: string) =>
  postToDeployment(operation, access, "/api/action", {
    path: functionPath,
    args: {},
    format: "json",
  });

/**
 * Sets environment variables on a deployment in one request.
 *
 * @returns Convex's reply, or `ConvexRequestError` when Convex cannot be reached or refuses.
 */
export const setVariables = (
  operation: Operation,
  access: ConvexAccess,
  changes: { name: string; value: string }[],
) => postToDeployment(operation, access, "/api/v1/update_environment_variables", { changes });

/**
 * Reads a deployment's environment variables.
 *
 * @returns Their values by name, or `ConvexRequestError` when Convex cannot be reached, refuses, or answers unexpectedly.
 */
export const listVariables = Effect.fnUntraced(function* ({ url, token }: ConvexAccess) {
  const reply = yield* send(
    "listVariables",
    HttpClientRequest.get(`${url}/api/v1/list_environment_variables`).pipe(
      HttpClientRequest.setHeader("Authorization", `Convex ${Redacted.value(token)}`),
    ),
  );

  const { environmentVariables } = yield* parseReply("listVariables", variablesSchema, reply);

  return environmentVariables;
});

const teamCredentials = Effect.gen(function* () {
  const { token, apiBaseUrl } = yield* yield* Convex.Credentials;

  return { apiBaseUrl, token: token ?? shouldNeverHappen("Alchemy found no Convex token") };
});

/** Gives access to a deployment with the team token Alchemy deploys with. */
export const teamAccess = (url: string) =>
  Effect.map(teamCredentials, ({ token }): ConvexAccess => ({ url, token }));

/**
 * Runs `use` with a deploy key that can do only `allowedActions`, and deletes the key afterwards
 * whatever happens. Convex ends the key itself after an hour if that fails.
 *
 * @returns What `use` returns, or `ConvexRequestError` when the key cannot be made.
 */
export const withShortLivedKey = Effect.fnUntraced(function* <A, E, R>(
  deploymentName: string,
  allowedActions: string[],
  use: (key: Redacted.Redacted) => Effect.Effect<A, E, R>,
) {
  const { token, apiBaseUrl } = yield* teamCredentials;

  const post = (operation: Operation, path: string, body: JsonValue) =>
    send(
      operation,
      HttpClientRequest.post(`${apiBaseUrl}/deployments/${deploymentName}/${path}`).pipe(
        HttpClientRequest.bearerToken(token),
        HttpClientRequest.bodyJsonUnsafe(body),
      ),
    );

  const now = yield* Clock.currentTimeMillis;
  const name = `huia-release-${now}`;

  return yield* Effect.acquireUseRelease(
    post("createDeployKey", "create_deploy_key", {
      name,
      allowedActions,
      expiresAt: now + KEY_LIFETIME_MS,
    }).pipe(
      Effect.flatMap((reply) => parseReply("createDeployKey", deployKeySchema, reply)),
      Effect.map(({ deployKey }) => Redacted.make(deployKey)),
    ),
    use,
    () =>
      post("deleteDeployKey", "delete_deploy_key", { id: name }).pipe(
        Effect.catchTag("ConvexRequestError", ({ message }) =>
          Effect.logWarning(`${message} The key ${name} stops working within an hour.`),
        ),
      ),
  );
});
