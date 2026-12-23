import { ConvexHttpClient } from "convex/browser";
import { getFunctionName } from "convex/server";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { Data, Effect } from "effect";
import type { Id } from "@/convex/_generated/dataModel";
import {
  ConvexHttpStatus,
  fetchTaggingConvexFailures,
  isConvexUnavailable,
} from "@/lib/convex-fetch-failures";
import { convexErrorMessage } from "@/shared/convex-error";
import type { McpScope } from "@/shared/mcp";
import type { MembershipRole } from "@/shared/permissions";

/** Authenticated MCP caller identity and Organisation context used for tool permissions and instructions. */
export type McpCallerContext = {
  readonly org: {
    readonly id: Id<"organizations">;
    readonly name: string;
    readonly timeZone: string;
    readonly country: string;
    readonly currency: string;
  };
  readonly role: MembershipRole;
  readonly userId: Id<"users">;
  readonly scopes: readonly McpScope[];
};

/**
 * Typed Convex query, mutation, and action caller passed to MCP tool handlers.
 *
 * A caller built by {@link classifyMcpConvexCaller} rejects only with an {@link McpConvexFailure}; any other rejection is a defect.
 */
export type McpConvexCaller = {
  query<Query extends FunctionReference<"query">>(
    query: Query,
    args: FunctionArgs<Query>,
  ): Promise<FunctionReturnType<Query>>;
  mutation<Mutation extends FunctionReference<"mutation">>(
    mutation: Mutation,
    args: FunctionArgs<Mutation>,
  ): Promise<FunctionReturnType<Mutation>>;
  action<Action extends FunctionReference<"action">>(
    action: Action,
    args: FunctionArgs<Action>,
  ): Promise<FunctionReturnType<Action>>;
};

/** Kind of Convex function an MCP call ran. */
export type McpConvexOperation = "query" | "mutation" | "action";

/** A Convex function rejected an MCP call with a `ConvexError` whose `message` is safe to show the caller. */
export class McpConvexRejected extends Data.TaggedError("McpConvexRejected")<{
  readonly operation: McpConvexOperation;
  readonly functionName: string;
  readonly reason: "ConvexError";
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * An MCP call to Convex failed without a message for the caller. Its `message` is for the operator reading the server log.
 *
 * `Unavailable`: the deployment was unreachable or answered with a 5xx, so a retry may succeed but a mutation or action may already have run. `RequestFailed`: the deployment refused the request with a 4xx, the function threw an error without `ConvexError` data, or the reply was unreadable; a retry will not help. `UnreadableConvexError`: the function's `ConvexError` data had no readable message.
 */
export class McpConvexCallFailed extends Data.TaggedError("McpConvexCallFailed")<{
  readonly operation: McpConvexOperation;
  readonly functionName: string;
  readonly reason: "Unavailable" | "RequestFailed" | "UnreadableConvexError";
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Expected failure of an MCP call to Convex. */
export type McpConvexFailure = McpConvexRejected | McpConvexCallFailed;

/** Reports whether a rejection came from a Convex call made through {@link classifyMcpConvexCaller}. */
export function isMcpConvexFailure(cause: unknown): cause is McpConvexFailure {
  return cause instanceof McpConvexRejected || cause instanceof McpConvexCallFailed;
}

/**
 * Brings a call through a caller built by {@link classifyMcpConvexCaller} into Effect, keeping its {@link McpConvexFailure} in the error channel.
 *
 * Any other rejection dies as a defect with the rejected value.
 */
export function mcpConvexEffect<Value>(
  call: () => Promise<Value>,
): Effect.Effect<Value, McpConvexFailure> {
  return Effect.tryPromise({
    try: call,
    catch: (cause) => {
      if (!isMcpConvexFailure(cause)) throw cause;

      return cause;
    },
  });
}

function mcpConvexFailure(
  operation: McpConvexOperation,
  functionName: string,
  cause: unknown,
): McpConvexFailure {
  const message = convexErrorMessage(cause);

  if (message !== null) {
    return new McpConvexRejected({
      operation,
      functionName,
      reason: "ConvexError",
      message,
      cause,
    });
  }

  const call = `MCP Convex ${operation} ${functionName}`;

  if (cause instanceof ConvexError) {
    return new McpConvexCallFailed({
      operation,
      functionName,
      reason: "UnreadableConvexError",
      message: `${call} rejected with ConvexError data that has no readable message. Throw a ConvexError with a message string from the function.`,
      cause,
    });
  }

  if (isConvexUnavailable(cause)) {
    return new McpConvexCallFailed({
      operation,
      functionName,
      reason: "Unavailable",
      message:
        operation === "query"
          ? `${call} failed because the Convex deployment was unreachable or answered with a 5xx. Check that the deployment is running and reachable.`
          : `${call} failed because the Convex deployment was unreachable or answered with a 5xx, so the ${operation} may or may not have run. Check that the deployment is running and reachable.`,
      cause,
    });
  }

  return new McpConvexCallFailed({
    operation,
    functionName,
    reason: "RequestFailed",
    message:
      cause instanceof ConvexHttpStatus
        ? `${call} was refused by Convex with HTTP ${cause.status}. Check the Convex deployment logs for the request.`
        : `${call} did not return a usable result from Convex. Check the Convex deployment logs for the function's error.`,
    cause,
  });
}

async function classifiedCall<Value>(
  operation: McpConvexOperation,
  reference: FunctionReference<McpConvexOperation>,
  call: () => Promise<Value>,
): Promise<Value> {
  try {
    return await call();
  } catch (cause) {
    throw mcpConvexFailure(operation, getFunctionName(reference), cause);
  }
}

/**
 * Wraps a raw Convex client so every rejection becomes an {@link McpConvexFailure} naming the operation and function.
 *
 * @throws {McpConvexRejected} From a returned method when the function rejects with a readable `ConvexError`.
 * @throws {McpConvexCallFailed} From a returned method when the request fails, the function throws another error, or its `ConvexError` has no readable message.
 */
export function classifyMcpConvexCaller(client: McpConvexCaller): McpConvexCaller {
  return {
    query: async (query, args) =>
      await classifiedCall("query", query, async () => await client.query(query, args)),
    mutation: async (mutation, args) =>
      await classifiedCall("mutation", mutation, async () => await client.mutation(mutation, args)),
    action: async (action, args) =>
      await classifiedCall("action", action, async () => await client.action(action, args)),
  };
}

/**
 * Creates an MCP Convex caller from a deployment URL that sends its requests through `fetchConvex` (the global `fetch`, looked up per request, by default); an access token authenticates every call, while omission leaves calls unauthenticated.
 *
 * @throws {McpConvexRejected} From a returned method when the function rejects with a readable `ConvexError`.
 * @throws {McpConvexCallFailed} From a returned method when the deployment is unreachable or answers with a 5xx (`Unavailable`), refuses the request with a 4xx, the function throws another error or the reply is unreadable (`RequestFailed`), or its `ConvexError` has no readable message.
 */
export function createHttpMcpConvexCaller(
  convexUrl: string,
  accessToken?: string,
  fetchConvex: typeof globalThis.fetch = async (input, init) => await globalThis.fetch(input, init),
): McpConvexCaller {
  const client = new ConvexHttpClient(convexUrl, {
    logger: false,
    fetch: fetchTaggingConvexFailures(fetchConvex),
  });

  if (accessToken) client.setAuth(accessToken);

  return classifyMcpConvexCaller({
    query: async (query, args) => await client.query(query, args),
    mutation: async (mutation, args) => await client.mutation(mutation, args),
    action: async (action, args) => await client.action(action, args),
  });
}
