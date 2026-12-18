import { ConvexHttpClient } from "convex/browser";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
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

/** Typed Convex query, mutation, and action caller passed to MCP tool handlers. */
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

/** Creates an MCP Convex caller from a deployment URL; an access token authenticates every call, while omission leaves calls unauthenticated. */
export function createHttpMcpConvexCaller(
  convexUrl: string,
  accessToken?: string,
): McpConvexCaller {
  const client = new ConvexHttpClient(convexUrl);

  if (accessToken) client.setAuth(accessToken);

  return {
    query: async (query, args) => await client.query(query, args),
    mutation: async (mutation, args) => await client.mutation(mutation, args),
    action: async (action, args) => await client.action(action, args),
  };
}
