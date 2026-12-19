import { ConvexHttpClient } from "convex/browser";
import { getFunctionName } from "convex/server";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { Data } from "effect";
import type { Id } from "@/convex/_generated/dataModel";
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

/** An MCP call to Convex failed without a message for the caller: the request failed, the function threw an unexpected error, or its `ConvexError` data had no readable message. */
export class McpConvexCallFailed extends Data.TaggedError("McpConvexCallFailed")<{
  readonly operation: McpConvexOperation;
  readonly functionName: string;
  readonly reason: "RequestFailed" | "UnreadableConvexError";
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Expected failure of an MCP call to Convex. */
export type McpConvexFailure = McpConvexRejected | McpConvexCallFailed;

/** Reports whether a rejection came from a Convex call made through {@link classifyMcpConvexCaller}. */
export function isMcpConvexFailure(cause: unknown): cause is McpConvexFailure {
  return cause instanceof McpConvexRejected || cause instanceof McpConvexCallFailed;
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

  return new McpConvexCallFailed({
    operation,
    functionName,
    reason: cause instanceof ConvexError ? "UnreadableConvexError" : "RequestFailed",
    message: `MCP Convex call failed without a message for the caller (${operation} ${functionName}). Inspect the cause in the server log, then retry the tool call.`,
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
 * Creates an MCP Convex caller from a deployment URL; an access token authenticates every call, while omission leaves calls unauthenticated.
 *
 * @throws {McpConvexRejected} From a returned method when the function rejects with a readable `ConvexError`.
 * @throws {McpConvexCallFailed} From a returned method when the request fails, the function throws another error, or its `ConvexError` has no readable message.
 */
export function createHttpMcpConvexCaller(
  convexUrl: string,
  accessToken?: string,
): McpConvexCaller {
  const client = new ConvexHttpClient(convexUrl);

  if (accessToken) client.setAuth(accessToken);

  return classifyMcpConvexCaller({
    query: async (query, args) => await client.query(query, args),
    mutation: async (mutation, args) => await client.mutation(mutation, args),
    action: async (action, args) => await client.action(action, args),
  });
}
