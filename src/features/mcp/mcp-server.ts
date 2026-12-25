import { McpServer } from "@modelcontextprotocol/server";
import type { JSONValue } from "@modelcontextprotocol/server";
import { Option, Schema } from "effect";
import type { McpCallerContext, McpConvexCaller } from "@/features/mcp/mcp-convex-client";
import { buildImageMcpTools } from "@/features/mcp/mcp-image-tools";
import { buildMcpServerInstructions } from "@/features/mcp/mcp-instructions";
import { buildReadMcpTools } from "@/features/mcp/mcp-read-tools";
import { buildWriteMcpTools } from "@/features/mcp/mcp-write-tools";
import { registerAllowedMcpTools } from "@/features/mcp/mcp-tool-helpers";
import type { AnyMcpToolDefinition, RunMcpEffect } from "@/features/mcp/mcp-tool-helpers";
import { mcpScopeGrants } from "@/shared/mcp";
import type { McpScope } from "@/shared/mcp";
import { hasPermission } from "@/shared/permissions";

/**
 * Name and version reported to MCP clients during server initialization.
 */
export const HUIA_MCP_SERVER_INFO = {
  name: "huia",
  version: "1.0.0",
} as const;

/**
 * Build the full MCP tool list for a caller, combining read, write, image and any extra tools.
 */
export function allHuiaMcpTools(
  caller: McpCallerContext,
  extraTools: readonly AnyMcpToolDefinition[] = [],
): AnyMcpToolDefinition[] {
  return [
    ...buildReadMcpTools(caller),
    ...buildWriteMcpTools(),
    ...buildImageMcpTools(),
    ...extraTools,
  ];
}

/**
 * Create an MCP server for a caller with only the tools their role and granted scopes allow, running each tool call with `runEffect`.
 */
export function createHuiaMcpServer(
  caller: McpCallerContext,
  convex: McpConvexCaller,
  runEffect: RunMcpEffect,
  extraTools: readonly AnyMcpToolDefinition[] = [],
): McpServer {
  const server = new McpServer(HUIA_MCP_SERVER_INFO, {
    capabilities: { tools: { listChanged: false } },
    instructions: buildMcpServerInstructions(caller),
  });

  registerAllowedMcpTools(
    server,
    allHuiaMcpTools(caller, extraTools),
    { caller, convex },
    runEffect,
  );

  return server;
}

const decodeToolCallEnvelope = Schema.decodeUnknownOption(
  Schema.Struct({
    method: Schema.Literal("tools/call"),
    params: Schema.Struct({ name: Schema.String }),
  }),
);

/**
 * Collect the tool names from `tools/call` envelopes in a JSON-RPC payload or batch, ignoring other messages.
 */
export function extractRequestedToolNames(payload: JSONValue): string[] {
  const items = Array.isArray(payload) ? payload : [payload];
  const names: string[] = [];

  for (const item of items) {
    const envelope = decodeToolCallEnvelope(item);

    if (Option.isSome(envelope)) names.push(envelope.value.params.name);
  }

  return names;
}

/**
 * Return the scope of the first requested tool the caller's role allows but their granted scopes do not, ignoring unknown or role-denied tools.
 */
export function findMissingScopeForToolCalls(
  toolNames: readonly string[],
  caller: McpCallerContext,
  tools: readonly Pick<AnyMcpToolDefinition, "name" | "scope" | "permission">[],
): McpScope | undefined {
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));

  for (const toolName of toolNames) {
    const tool = toolsByName.get(toolName);

    if (!tool || !hasPermission(caller.role, tool.permission)) continue;

    if (!mcpScopeGrants(caller.scopes.join(" "), tool.scope)) return tool.scope;
  }

  return undefined;
}
