import { McpServer, type JSONValue } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpCallerContext, McpConvexCaller } from "@/features/mcp/mcp-convex-client";
import { buildImageMcpTools } from "@/features/mcp/mcp-image-tools";
import { buildMcpServerInstructions } from "@/features/mcp/mcp-instructions";
import { buildReadMcpTools } from "@/features/mcp/mcp-read-tools";
import { buildWriteMcpTools } from "@/features/mcp/mcp-write-tools";
import {
  registerAllowedMcpTools,
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import { mcpScopeGrants, type McpScope } from "@/shared/mcp";
import { hasPermission } from "@/shared/permissions";

export const HUIA_MCP_SERVER_INFO = {
  name: "huia",
  version: "1.0.0",
} as const;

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

export function createHuiaMcpServer(
  caller: McpCallerContext,
  convex: McpConvexCaller,
  extraTools: readonly AnyMcpToolDefinition[] = [],
): McpServer {
  const server = new McpServer(HUIA_MCP_SERVER_INFO, {
    capabilities: { tools: { listChanged: false } },
    instructions: buildMcpServerInstructions(caller),
  });

  registerAllowedMcpTools(server, allHuiaMcpTools(caller, extraTools), { caller, convex });

  return server;
}

const toolCallEnvelopeSchema = z.object({
  method: z.literal("tools/call"),
  params: z.object({ name: z.string() }),
});

export function extractRequestedToolNames(payload: JSONValue): string[] {
  const items = Array.isArray(payload) ? payload : [payload];
  const names: string[] = [];

  for (const item of items) {
    const envelope = toolCallEnvelopeSchema.safeParse(item);

    if (envelope.success) names.push(envelope.data.params.name);
  }

  return names;
}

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
