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
 * Chooses the HTTP status a server route answers a `ConvexQueryError` with: 503 when the deployment could not run the query, 500 when it rejected a query whose arguments the route built itself.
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
   * @returns The query result, or fails with `ConvexQueryError` when the query throws a `ConvexError` (`Rejected`) or the deployment cannot run it (`Unavailable`).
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

  return new ConvexQueryError({
    operation: "query",
    reason: "Unavailable",
    functionName,
    message: `Convex could not run the ${functionName} query. Check that VITE_CONVEX_URL points at a running deployment, then retry.`,
    cause,
  });
}

/**
 * Builds the `ConvexPublicClient` from `VITE_CONVEX_URL`.
 *
 * @throws Dies when `ConvexHttpClient` refuses `VITE_CONVEX_URL` as a deployment URL; `env.ts` has already parsed it as a URL, so this is a misconfigured deployment that breaks the browser client too.
 */
export const makeConvexPublicClient = Effect.sync(() => {
  const client = new ConvexHttpClient(env.VITE_CONVEX_URL);

  return ConvexPublicClient.of({
    query: <Query extends PublicQuery>(query: Query, ...args: OptionalRestArgs<Query>) =>
      Effect.tryPromise({
        try: async () => await client.query(query, ...args),
        catch: (cause) => convexQueryError(getFunctionName(query), cause),
      }),
  });
});

/** `ConvexPublicClient` Layer built by `makeConvexPublicClient`; it has no Effect service dependencies. */
export const convexPublicClientLayerWithoutDependencies = Layer.effect(
  ConvexPublicClient,
  makeConvexPublicClient,
);

/** Production `ConvexPublicClient` Layer. */
export const convexPublicClientLayer = convexPublicClientLayerWithoutDependencies;

/** `ConvexPublicClient` Layer for a deployment that cannot be reached: every query fails as `Unavailable` without a network call. */
export const convexPublicClientTestLayer = Layer.succeed(
  ConvexPublicClient,
  ConvexPublicClient.of({
    query: <Query extends PublicQuery>(query: Query, ..._args: OptionalRestArgs<Query>) =>
      Effect.fail(convexQueryError(getFunctionName(query), new Error("Convex is unreachable"))),
  }),
);
