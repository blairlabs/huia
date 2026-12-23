import type { McpConvexFailure } from "@/features/mcp/mcp-convex-client";
import { serverErrorFields } from "@/lib/server-log";
import type { LogFields } from "@/shared/log-line";

/** Builds the log fields that name an MCP request answered with `status`. A tool call that fails is still answered with 200. */
export function mcpRequestFields(status: number) {
  return { route: "/mcp", method: "POST", status } satisfies LogFields;
}

/** Builds the log fields of a failed MCP call to Convex, with its error chain and Convex Request ID. */
export function mcpConvexFailureFields(failure: McpConvexFailure): LogFields {
  return {
    errorTag: failure._tag,
    operation: failure.operation,
    functionName: failure.functionName,
    reason: failure.reason,
    ...serverErrorFields(failure),
  };
}
