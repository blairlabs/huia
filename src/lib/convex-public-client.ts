import { ConvexHttpClient } from "convex/browser";
import { getFunctionName } from "convex/server";
import type { FunctionReference, FunctionReturnType, OptionalRestArgs } from "convex/server";
import { ConvexError } from "convex/values";
import { Context, Data, Effect, Layer } from "effect";
import { env } from "@/lib/env";
import { casesHandled } from "@/shared/defects";

type PublicQuery = FunctionReference<"query">;

/** Failure returned when a public Convex query rejects or the Convex deployment cannot be reached. */
export class ConvexQueryError extends Data.TaggedError("ConvexQueryError")<{
  readonly operation: "query";
  readonly reason: "Rejected" | "Unavailable";
  readonly functionName: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Chooses the HTTP status a server route answers a `ConvexQueryError` with: 503 when the deployment could not run the query, 500 when it refused the request or the query itself failed, which a retry would not fix.
 *
 * @returns 500 for `Rejected`, 503 for `Unavailable`.
 */
export function convexQueryErrorStatus(error: ConvexQueryError): 500 | 503 {
  switch (error.reason) {
    case "Rejected":
      return 500;
    case "Unavailable":
      return 503;
    default:
      return casesHandled(error.reason);
  }
}

/** Unauthenticated Convex queries run by server routes. */
export interface IConvexPublicClient {
  /**
   * Runs a public Convex query.
   *
   * @returns The query result, or fails with `ConvexQueryError` when the deployment is unreachable or answers with a 5xx (`Unavailable`), or refuses the request with a 4xx or the query throws (`Rejected`).
   */
  readonly query: <Query extends PublicQuery>(
    query: Query,
    ...args: OptionalRestArgs<Query>
  ) => Effect.Effect<FunctionReturnType<Query>, ConvexQueryError>;
}

/** Effect service wrapping `ConvexHttpClient` for server routes. */
export class ConvexPublicClient extends Context.Service<ConvexPublicClient, IConvexPublicClient>()(
  "huia/ConvexPublicClient",
) {}

/** Convex answers a query that ran and failed with this status (`STATUS_CODE_UDF_FAILED`, which `convex/browser` does not export); every other non-OK status means the request did not reach the function. */
const convexFunctionFailedStatus = 560;

/** `fetch` to the Convex deployment rejected, so the query never reached it. */
class ConvexUnreachable extends Data.TaggedError("ConvexUnreachable")<{
  readonly cause: unknown;
}> {}

/** The Convex deployment answered with a non-OK HTTP status other than the function-failed one. */
class ConvexHttpStatus extends Data.TaggedError("ConvexHttpStatus")<{
  readonly status: number;
}> {}

/**
 * Wraps `fetch` so `ConvexHttpClient` rethrows a tagged failure instead of replacing an unreachable deployment or an HTTP status with a plain `Error`.
 *
 * The status alone classifies a non-OK response, so its body is cancelled unread and a connection dropped mid-body cannot change the classification.
 *
 * @throws `ConvexUnreachable` when `fetch` rejects, `ConvexHttpStatus` for a non-OK response other than the function-failed status.
 */
function fetchTaggingConvexFailures(fetchConvex: typeof globalThis.fetch): typeof globalThis.fetch {
  return async (input, init) => {
    const response = await fetchConvex(input, init).catch((cause: unknown) => {
      throw new ConvexUnreachable({ cause });
    });

    if (!response.ok && response.status !== convexFunctionFailedStatus) {
      void response.body?.cancel().catch(() => undefined);
      throw new ConvexHttpStatus({ status: response.status });
    }

    return response;
  };
}

function convexQueryError(functionName: string, cause: unknown): ConvexQueryError {
  if (cause instanceof ConvexError) {
    return new ConvexQueryError({
      operation: "query",
      reason: "Rejected",
      functionName,
      message: `Convex rejected the ${functionName} query. Check the query's arguments and the deployment logs.`,
      cause,
    });
  }

  if (
    cause instanceof ConvexUnreachable ||
    (cause instanceof ConvexHttpStatus && cause.status >= 500)
  ) {
    return new ConvexQueryError({
      operation: "query",
      reason: "Unavailable",
      functionName,
      message: `Convex could not run the ${functionName} query. Check that VITE_CONVEX_URL points at a running deployment, then retry.`,
      cause,
    });
  }

  if (cause instanceof ConvexHttpStatus) {
    return new ConvexQueryError({
      operation: "query",
      reason: "Rejected",
      functionName,
      message: `Convex refused the ${functionName} query with HTTP ${cause.status}. Check that VITE_CONVEX_URL names an existing deployment, and the deployment logs.`,
      cause,
    });
  }

  return new ConvexQueryError({
    operation: "query",
    reason: "Rejected",
    functionName,
    message: `The ${functionName} query did not return a usable result from Convex. Check the deployment logs for the function.`,
    cause,
  });
}

/**
 * Builds a `ConvexPublicClient` for `VITE_CONVEX_URL` that sends its requests through `fetchConvex`.
 *
 * @throws Dies when `ConvexHttpClient` refuses `VITE_CONVEX_URL` as a deployment URL; `env.ts` has already parsed it as a URL, so this is a misconfigured deployment that breaks the browser client too.
 */
export const makeConvexPublicClient = (fetchConvex: typeof globalThis.fetch) =>
  Effect.sync(() => {
    const client = new ConvexHttpClient(env.VITE_CONVEX_URL, {
      fetch: fetchTaggingConvexFailures(fetchConvex),
    });

    return ConvexPublicClient.of({
      query: <Query extends PublicQuery>(query: Query, ...args: OptionalRestArgs<Query>) =>
        Effect.tryPromise({
          try: async () => await client.query(query, ...args),
          catch: (cause) => convexQueryError(getFunctionName(query), cause),
        }),
    });
  });

/** `ConvexPublicClient` Layer built by `makeConvexPublicClient`; it has no Effect service dependencies. It looks up the global `fetch` on each request, as `ConvexHttpClient` does by default. */
export const convexPublicClientLayerWithoutDependencies = Layer.effect(
  ConvexPublicClient,
  makeConvexPublicClient(async (input, init) => await globalThis.fetch(input, init)),
);

/** Production `ConvexPublicClient` Layer. */
export const convexPublicClientLayer = convexPublicClientLayerWithoutDependencies;

/** `ConvexPublicClient` Layer for a deployment that cannot be reached: every query fails as `Unavailable` without a network call. */
export const convexPublicClientTestLayer = Layer.succeed(
  ConvexPublicClient,
  ConvexPublicClient.of({
    query: <Query extends PublicQuery>(query: Query, ..._args: OptionalRestArgs<Query>) =>
      Effect.fail(
        convexQueryError(
          getFunctionName(query),
          new ConvexUnreachable({ cause: new Error("Convex is unreachable") }),
        ),
      ),
  }),
);
