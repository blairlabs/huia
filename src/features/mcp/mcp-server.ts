import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpCallerContext, McpConvexCaller } from "@/features/mcp/mcp-convex-client";
import { buildMcpServerInstructions } from "@/features/mcp/mcp-instructions";
import { buildReadMcpTools } from "@/features/mcp/mcp-read-tools";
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
  return [...buildReadMcpTools(caller), ...extraTools];
}

export function createHuiaMcpServer(
  caller: McpCallerContext,
  convex: McpConvexCaller,
  extraTools: readonly AnyMcpToolDefinition[] = [],
): McpServer {
  const server = new McpServer(HUIA_MCP_SERVER_INFO, {
    instructions: buildMcpServerInstructions(caller),
  });

  registerAllowedMcpTools(server, allHuiaMcpTools(caller, extraTools), { caller, convex });

  return server;
}

const toolCallEnvelopeSchema = z.object({
  method: z.literal("tools/call"),
  params: z.object({ name: z.string() }),
});

const rawMessagesSchema = z.union([z.array(z.unknown()), z.unknown()]);

export function parseRequestedToolNames(rawJson: string): string[] {
  try {
    const parsed = rawMessagesSchema.safeParse(JSON.parse(rawJson));

    if (!parsed.success) return [];

    const items = Array.isArray(parsed.data) ? parsed.data : [parsed.data];
    const names: string[] = [];

    for (const item of items) {
      const envelope = toolCallEnvelopeSchema.safeParse(item);

      if (envelope.success) names.push(envelope.data.params.name);
    }

    return names;
  } catch {
    return [];
  }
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
