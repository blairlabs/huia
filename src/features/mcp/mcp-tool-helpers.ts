import type {
  CallToolResult,
  JSONObject,
  JSONValue,
  McpServer,
  StandardSchemaWithJSON,
} from "@modelcontextprotocol/server";
import type { PaginationOptions } from "convex/server";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { McpIdTable } from "@/convex/mcp";
import type { McpCallerContext, McpConvexCaller } from "@/features/mcp/mcp-convex-client";
import { convexErrorMessage } from "@/shared/convex-error";
import { mcpScopeGrants, type McpScope } from "@/shared/mcp";
import { hasPermission, type Permission } from "@/shared/permissions";
import { base64url } from "@/shared/random-token";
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

export function emptyStringAsUndefined<Schema extends z.ZodType>(schema: Schema) {
  return z.preprocess((value) => (value === "" ? undefined : value), schema);
}

export function optionalStringInput(description?: string) {
  const inner = description ? z.string().describe(description).optional() : z.string().optional();

  return emptyStringAsUndefined(inner);
}

export const mcpPaginationInputFields = {
  limit: emptyStringAsUndefined(
    z.number().int().min(1).max(TABLE_PAGE_SIZE).default(MCP_DEFAULT_PAGE_SIZE),
  ),
  cursor: optionalStringInput("nextCursor from the previous page."),
};

export function paginatedOutputSchema<Item extends z.ZodType>(itemSchema: Item) {
  return z.object({
    items: z.array(itemSchema),
    nextCursor: z.string().nullable(),
    isDone: z.boolean(),
  });
}

export const MCP_CURSOR_INVALID_MESSAGE = "cursor is invalid for this query; omit it to start over";

type ConvexPage<Row> = {
  readonly page: readonly Row[];
  readonly continueCursor: string;
  readonly isDone: boolean;
};

type McpPageQuery = Readonly<Record<string, string | number | boolean | undefined>>;

type McpPageArgs = { readonly limit: number; readonly cursor?: string } & McpPageQuery;

const MCP_CURSOR_HASH_BYTES = 12;

function fromBase64url(text: string): Uint8Array {
  return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) =>
    char.charCodeAt(0),
  );
}

function mcpCursorQueryKey(toolName: string, query: McpPageQuery): string {
  const params = Object.entries(query)
    .filter(([, value]) => value !== undefined)
    .toSorted(([a], [b]) => (a < b ? -1 : 1));

  return JSON.stringify([toolName, params]);
}

async function mcpCursorHash(queryKey: string, convexCursor: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([queryKey, convexCursor])),
  );

  return base64url(new Uint8Array(digest, 0, MCP_CURSOR_HASH_BYTES));
}

async function encodeMcpCursor(queryKey: string, convexCursor: string): Promise<string> {
  const encodedCursor = base64url(new TextEncoder().encode(convexCursor));

  return `${encodedCursor}.${await mcpCursorHash(queryKey, convexCursor)}`;
}

async function decodeMcpCursor(queryKey: string, cursor: string): Promise<string | null> {
  const [encodedCursor, hash, ...rest] = cursor.split(".");

  if (encodedCursor === undefined || hash === undefined || rest.length > 0) return null;

  try {
    const convexCursor = new TextDecoder("utf-8", { fatal: true }).decode(
      fromBase64url(encodedCursor),
    );

    return hash === (await mcpCursorHash(queryKey, convexCursor)) ? convexCursor : null;
  } catch {
    return null;
  }
}

async function confirmFullPageIsNotLast<Row>(
  page: ConvexPage<Row>,
  numItems: number,
  fetchPage: (paginationOpts: PaginationOptions) => Promise<ConvexPage<Row>>,
): Promise<ConvexPage<Row>> {
  if (page.isDone || page.page.length < numItems) return page;

  const next = await fetchPage({ numItems: 1, cursor: page.continueCursor });

  return next.isDone && next.page.length === 0 ? { ...page, isDone: true } : page;
}

export async function mcpPageResult<Row>(
  toolName: string,
  { limit, cursor, ...query }: McpPageArgs,
  fetchPage: (paginationOpts: PaginationOptions) => Promise<ConvexPage<Row>>,
  toItem: (row: Row) => JSONValue,
  options: { readonly peekPastFullPage?: boolean } = {},
): Promise<CallToolResult> {
  const queryKey = mcpCursorQueryKey(toolName, query);
  const convexCursor = cursor === undefined ? null : await decodeMcpCursor(queryKey, cursor);

  if (convexCursor === null && cursor !== undefined) {
    return mcpToolError(MCP_CURSOR_INVALID_MESSAGE);
  }

  const fetched = await fetchPage({ numItems: limit, cursor: convexCursor });

  const page = options.peekPastFullPage
    ? await confirmFullPageIsNotLast(fetched, limit, fetchPage)
    : fetched;

  return mcpToolSuccess({
    items: page.page.map(toItem),
    nextCursor:
      page.isDone || !page.continueCursor
        ? null
        : await encodeMcpCursor(queryKey, page.continueCursor),
    isDone: page.isDone,
  });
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

const mcpIdSchemas = new WeakSet<z.core.$ZodType>();

export function markMcpId<Schema extends z.ZodType>(schema: Schema): Schema {
  mcpIdSchemas.add(schema);

  return schema;
}

export function mcpId(description?: string) {
  const id = z.string().min(1);

  return markMcpId(description === undefined ? id : id.describe(description));
}

const dropMcpJsonSchemaNoise: NonNullable<z.core.JSONSchemaGeneratorParams["override"]> = ({
  zodSchema,
  jsonSchema,
}) => {
  if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;

  if (mcpIdSchemas.has(zodSchema)) delete jsonSchema.minLength;
};

export function mcpEmittedInputSchema<Input, Output>(
  schema: StandardSchemaWithJSON<Input, Output>,
): StandardSchemaWithJSON<Input, Output> {
  const standard = schema["~standard"];

  return {
    "~standard": {
      ...standard,
      jsonSchema: {
        ...standard.jsonSchema,
        input(options) {
          const { $schema: _dialect, ...json } = standard.jsonSchema.input({
            ...options,
            libraryOptions: { ...options.libraryOptions, override: dropMcpJsonSchemaNoise },
          });

          return json;
        },
      },
    },
  };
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
  readonly inputSchema: z.ZodType & StandardSchemaWithJSON;
  readonly register: (server: McpServer, ctx: McpToolExecutionContext) => void;
};

const MCP_ID_ENTITIES: Readonly<Record<McpIdTable, string>> = {
  events: "Event",
  registrations: "Registration",
  participantFields: "Participant Field",
  discountCodes: "Discount Code",
  waitlistEntries: "Waitlist Entry",
  emailCampaigns: "Campaign",
  tickets: "Ticket",
  auditLog: "Audit log entry",
};

export type McpIdArgs<Args> = { readonly [Arg in keyof Args & string]?: McpIdTable };

const mcpIdArgValuesSchema = z.record(
  z.string(),
  z
    .union([
      z.string().transform((id) => [{ suffix: "", id }]),
      z
        .array(z.string())
        .transform((ids) => ids.map((id, index) => ({ suffix: `[${index}]`, id }))),
    ])
    .catch([]),
);

type McpIdArgValues = z.output<typeof mcpIdArgValuesSchema>;

function mcpIdLookups(ids: Readonly<Partial<Record<string, McpIdTable>>>, values: McpIdArgValues) {
  return Object.entries(ids).flatMap(([arg, table]) =>
    table === undefined
      ? []
      : (values[arg] ?? []).map(({ suffix, id }) => ({ arg: `${arg}${suffix}`, table, id })),
  );
}

async function missingMcpIdMessage(
  ids: Readonly<Partial<Record<string, McpIdTable>>>,
  values: McpIdArgValues,
  convex: McpConvexCaller,
): Promise<string | null> {
  const lookups = mcpIdLookups(ids, values);

  if (lookups.length === 0) return null;

  try {
    const missing = await convex.query(api.mcp.findMissingId, { ids: lookups });

    return missing ? `${MCP_ID_ENTITIES[missing.table]} not found (${missing.arg})` : null;
  } catch {
    return null;
  }
}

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
  readonly ids?: McpIdArgs<z.output<InputSchema>>;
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
    inputSchema: config.inputSchema,
    register(server, ctx) {
      server.registerTool(
        config.name,
        {
          title: config.title,
          description: config.description,
          inputSchema: mcpEmittedInputSchema<z.input<InputSchema>, z.output<InputSchema>>(
            config.inputSchema,
          ),
          outputSchema: config.outputSchema,
          annotations: config.annotations,
        },
        async (args) => {
          try {
            return await config.handler(args, ctx);
          } catch (cause) {
            return mcpToolError(
              convexErrorMessage(cause) ??
                (await missingMcpIdMessage(
                  config.ids ?? {},
                  mcpIdArgValuesSchema.catch({}).parse(args),
                  ctx.convex,
                )) ??
                config.fallbackError,
            );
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
