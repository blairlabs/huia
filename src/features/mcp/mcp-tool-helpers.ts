import type {
  CallToolResult,
  JSONObject,
  McpServer,
  StandardSchemaWithJSON,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpCallerContext, McpConvexCaller } from "@/features/mcp/mcp-convex-client";
import { userFacingErrorMessage } from "@/shared/convex-error";
import { mcpScopeGrants, type McpScope } from "@/shared/mcp";
import { hasPermission, type Permission } from "@/shared/permissions";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";

export const MCP_DEFAULT_PAGE_SIZE = 25;

export type RequiredToolAnnotations = {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
};

export const READ_TOOL_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export function optionalStringInput(description?: string) {
  const inner = description ? z.string().describe(description).optional() : z.string().optional();

  return z.preprocess((value) => (value === "" ? undefined : value), inner);
}

export function optionalSchemaInput<Schema extends z.ZodType>(
  schema: Schema,
  description?: string,
) {
  const inner = description ? schema.describe(description).optional() : schema.optional();

  return z.preprocess((value) => (value === "" ? undefined : value), inner);
}

export const mcpPaginationInputFields = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(TABLE_PAGE_SIZE)
    .default(MCP_DEFAULT_PAGE_SIZE)
    .describe(`Maximum number of items to return (1 to ${TABLE_PAGE_SIZE}).`),
  cursor: optionalStringInput("Pagination cursor returned as nextCursor by a previous call."),
};

export function paginatedOutputSchema<Item extends z.ZodType>(itemSchema: Item) {
  return z.object({
    items: z.array(itemSchema),
    nextCursor: z.string().nullable(),
    isDone: z.boolean(),
  });
}

export function toPaginatedOutput<T>(result: {
  readonly page: readonly T[];
  readonly continueCursor: string;
  readonly isDone: boolean;
}) {
  return {
    items: [...result.page],
    nextCursor: result.isDone || !result.continueCursor ? null : result.continueCursor,
    isDone: result.isDone,
  };
}

export function mcpToolSuccess(structuredContent: JSONObject): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

export function mcpToolError(message: string): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}

const INVALID_ID_VALIDATOR_ERROR = /Validator error|ArgumentValidationError.*v\.id\(/;

export function mcpErrorResult(cause: unknown, fallback: string): CallToolResult {
  const userMessage = userFacingErrorMessage(cause, "");

  if (userMessage) return mcpToolError(userMessage);

  if (cause instanceof Error && INVALID_ID_VALIDATOR_ERROR.test(cause.message)) {
    return mcpToolError(fallback);
  }

  return mcpToolError(fallback);
}

export type McpToolExecutionContext = {
  readonly caller: McpCallerContext;
  readonly convex: McpConvexCaller;
};

export type AnyMcpToolDefinition = {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly scope: McpScope;
  readonly permission: Permission;
  readonly annotations: RequiredToolAnnotations;
  readonly register: (server: McpServer, ctx: McpToolExecutionContext) => void;
};

export function defineMcpTool<InputSchema extends z.ZodType & StandardSchemaWithJSON>(config: {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly scope: McpScope;
  readonly permission: Permission;
  readonly annotations: RequiredToolAnnotations;
  readonly inputSchema: InputSchema;
  readonly outputSchema: StandardSchemaWithJSON;
  readonly fallbackError: string;
  readonly handler: (
    args: z.output<InputSchema>,
    ctx: McpToolExecutionContext,
  ) => Promise<CallToolResult>;
}): AnyMcpToolDefinition {
  return {
    name: config.name,
    title: config.title,
    description: config.description,
    scope: config.scope,
    permission: config.permission,
    annotations: config.annotations,
    register(server, ctx) {
      const inputSchema: StandardSchemaWithJSON = config.inputSchema;

      server.registerTool(
        config.name,
        {
          title: config.title,
          description: config.description,
          inputSchema,
          outputSchema: config.outputSchema,
          annotations: config.annotations,
        },
        async (rawArgs) => {
          try {
            return await config.handler(config.inputSchema.parse(rawArgs), ctx);
          } catch (cause) {
            return mcpErrorResult(cause, config.fallbackError);
          }
        },
      );
    },
  };
}

export function callerCanUseTool(
  caller: McpCallerContext,
  tool: Pick<AnyMcpToolDefinition, "scope" | "permission">,
): boolean {
  return (
    hasPermission(caller.role, tool.permission) &&
    mcpScopeGrants(caller.scopes.join(" "), tool.scope)
  );
}

export function registerAllowedMcpTools(
  server: McpServer,
  tools: readonly AnyMcpToolDefinition[],
  ctx: McpToolExecutionContext,
): void {
  for (const tool of tools) {
    if (!callerCanUseTool(ctx.caller, tool)) continue;
    tool.register(server, ctx);
  }
}
