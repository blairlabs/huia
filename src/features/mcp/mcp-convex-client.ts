import { ConvexHttpClient } from "convex/browser";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";
import type { McpScope } from "@/shared/mcp";
import type { MembershipRole } from "@/shared/permissions";

export type McpCallerContext = {
  readonly org: {
    readonly id: Id<"organizations">;
    readonly name: string;
    readonly timeZone: string;
    readonly phoneCountry: string;
    readonly currency: string;
  };
  readonly role: MembershipRole;
  readonly userId: Id<"users">;
  readonly scopes: readonly McpScope[];
};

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
