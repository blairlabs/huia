import type {
  CallToolResult,
  JSONObject,
  JSONValue,
  McpServer,
  StandardSchemaWithJSON,
} from "@modelcontextprotocol/server";
import type { PaginationOptions } from "convex/server";
import { Effect, Predicate, Result } from "effect";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { McpIdTable } from "@/convex/mcp";
import { mcpConvexEffect } from "@/features/mcp/mcp-convex-client";
import type {
  McpCallerContext,
  McpConvexCaller,
  McpConvexCallFailed,
  McpConvexFailure,
} from "@/features/mcp/mcp-convex-client";
import { mcpConvexFailureFields, mcpRequestFields } from "@/features/mcp/mcp-log-fields";
import { organizationOutputFromDoc } from "@/features/mcp/mcp-schemas";
import { serverErrorFields, writeServerLog } from "@/lib/server-log";
import { mcpScopeGrants } from "@/shared/mcp";
import type { McpScope } from "@/shared/mcp";
import { hasPermission } from "@/shared/permissions";
import type { Permission } from "@/shared/permissions";
import { base64url } from "@/shared/random-token";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";

/**
 * Page size used when an MCP paginated tool call omits `limit`.
 */
export const MCP_DEFAULT_PAGE_SIZE = 25;

/**
 * All four MCP tool behaviour hints with every field required.
 */
export type RequiredToolAnnotations = {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
};

/**
 * MCP tool annotations for read-only, non-destructive, idempotent tools that touch only Huia data.
 */
export const READ_TOOL_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/**
 * Wrap a schema so an empty string input is treated as `undefined` before validation.
 */
export function emptyStringAsUndefined<Schema extends z.ZodType>(schema: Schema) {
  return z.preprocess((value) => (value === "" ? undefined : value), schema);
}

/**
 * Build an optional string input schema that treats an empty string as omitted.
 */
export function optionalStringInput(description?: string) {
  const inner = description ? z.string().describe(description).optional() : z.string().optional();

  return emptyStringAsUndefined(inner);
}

/**
 * Shared pagination input fields: a capped page size defaulting to {@link MCP_DEFAULT_PAGE_SIZE} and the opaque cursor from the previous page's `nextCursor`.
 */
export const mcpPaginationInputFields = {
  limit: emptyStringAsUndefined(
    z.number().int().min(1).max(TABLE_PAGE_SIZE).default(MCP_DEFAULT_PAGE_SIZE),
  ),
  cursor: optionalStringInput("nextCursor from the previous page."),
};

/**
 * Build the structured output schema for a paginated tool result with `items`, `nextCursor` and `isDone`.
 */
export function paginatedOutputSchema<Item extends z.ZodType>(itemSchema: Item) {
  return z.object({
    items: z.array(itemSchema),
    nextCursor: z.string().nullable(),
    isDone: z.boolean(),
  });
}

/**
 * Error message returned when a pagination cursor is malformed or was issued for a different tool or query.
 */
export const MCP_CURSOR_INVALID_MESSAGE = "cursor is invalid for this query; omit it to start over";

type ConvexPage<Row> = {
  readonly page: readonly Row[];
  readonly continueCursor: string;
  readonly isDone: boolean;
};

type McpPageQuery = Readonly<Record<string, string | number | boolean | undefined>>;

type McpPageArgs = { readonly limit: number; readonly cursor?: string } & McpPageQuery;

const MCP_CURSOR_HASH_BYTES = 12;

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
  return `${await mcpCursorHash(queryKey, convexCursor)}.${convexCursor}`;
}

async function decodeMcpCursor(queryKey: string, cursor: string): Promise<string | null> {
  const separator = cursor.indexOf(".");

  if (separator <= 0 || separator === cursor.length - 1) return null;

  const hash = cursor.slice(0, separator);
  const convexCursor = cursor.slice(separator + 1);

  return hash === (await mcpCursorHash(queryKey, convexCursor)) ? convexCursor : null;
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

/**
 * Run a paginated query and return a tool result whose opaque cursor is bound to the tool name and query filters.
 *
 * Set `peekPastFullPage` to fetch one extra row when a page is full, so `isDone` is accurate and no empty trailing page is advertised.
 */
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

/**
 * Return a successful MCP tool result with the value as both structured content and JSON text.
 */
export function mcpToolSuccess(structuredContent: JSONObject): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

/**
 * Return an MCP tool error result carrying a plain-text message and no structured content.
 */
export function mcpToolError(message: string): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}

const MCP_NOT_FOUND_MESSAGES = {
  event: "Event not found. Check the id with list_events.",
  registration: "Registration not found. Check the id with list_registrations.",
  waitlist_entry: "Waitlist entry not found. Check the id with list_waitlist.",
  checkout: "Checkout not found. Check the id with list_checkouts.",
  discount_code: "Discount code not found. Check the id with list_discount_codes.",
  campaign: "Campaign not found. Check the id with list_campaigns.",
  participant_field: "Participant field not found. Check the id with list_participant_fields.",
} as const;

/** Kind of record a tool reads back, named as the `fetch` tool's `type`. */
export type McpRecordKind = keyof typeof MCP_NOT_FOUND_MESSAGES;

/**
 * Return an MCP tool error saying the record was not found and which list tool shows valid ids.
 */
export function mcpNotFoundError(kind: McpRecordKind): CallToolResult {
  return mcpToolError(MCP_NOT_FOUND_MESSAGES[kind]);
}

/**
 * Return the record as a successful tool result, or the not-found error for its kind when it is null.
 */
export function mcpRecordResult(kind: McpRecordKind, record: JSONObject | null): CallToolResult {
  return record ? mcpToolSuccess(record) : mcpNotFoundError(kind);
}

/**
 * Read the Organisation and return it as a successful tool result.
 */
export async function mcpOrganizationResult(convex: McpConvexCaller): Promise<CallToolResult> {
  return mcpToolSuccess(organizationOutputFromDoc(await convex.query(api.organizations.get, {})));
}

/**
 * Build a string schema for a record id, with an optional description shown in the tool's input schema.
 */
export function mcpId(description?: string) {
  return description === undefined ? z.string() : z.string().describe(description);
}

const dropMcpJsonSchemaNoise: NonNullable<z.core.JSONSchemaGeneratorParams["override"]> = ({
  jsonSchema,
}) => {
  if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
};

function mcpEmittedSchema<Input, Output>(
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
        output(options) {
          const { $schema: _dialect, ...json } = standard.jsonSchema.output({
            ...options,
            libraryOptions: { ...options.libraryOptions, override: dropMcpJsonSchemaNoise },
          });

          return json;
        },
      },
    },
  };
}

/** Logs a tool result that does not match its output schema, which the MCP SDK only tells the client about. */
function loggingInvalidOutput(
  tool: string,
  schema: StandardSchemaWithJSON,
): StandardSchemaWithJSON {
  const standard = schema["~standard"];

  return {
    "~standard": {
      ...standard,
      async validate(value) {
        const result = await standard.validate(value);

        if (result.issues) {
          writeServerLog("error", "MCP tool returned an invalid result", {
            ...mcpRequestFields(TOOL_ERROR_STATUS),
            tool,
            issuePaths: result.issues
              .slice(0, 5)
              .map(({ path = [] }) =>
                path
                  .map((segment) => String(Predicate.isObject(segment) ? segment.key : segment))
                  .join("."),
              ),
          });
        }

        return result;
      },
    },
  };
}

/**
 * Per-request caller identity and Convex access passed to each registered tool handler.
 */
export type McpToolExecutionContext = {
  readonly caller: McpCallerContext;
  readonly convex: McpConvexCaller;
};

/**
 * Runs an MCP tool call's Effect program to the `Promise` the MCP SDK's tool callback returns, on the runtime serving the request.
 */
export type RunMcpEffect = <A>(effect: Effect.Effect<A>) => Promise<A>;

/**
 * Registered MCP tool metadata, access requirements and schema used to register it on a server.
 */
export type AnyMcpToolDefinition = {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly scope: McpScope;
  readonly permission: Permission;
  readonly annotations: RequiredToolAnnotations;
  readonly inputSchema: z.ZodType & StandardSchemaWithJSON;
  readonly register: (
    server: McpServer,
    ctx: McpToolExecutionContext,
    runEffect: RunMcpEffect,
  ) => void;
};

const MCP_ID_ENTITIES: Readonly<Record<McpIdTable, string>> = {
  events: "Event",
  registrations: "Registration",
  participantFields: "Participant field",
  discountCodes: "Discount code",
  waitlistEntries: "Waitlist entry",
  emailCampaigns: "Campaign",
  tickets: "Ticket",
  auditLog: "Audit log entry",
};

/**
 * Map of id-argument names to the tables whose records they identify, used to report a missing record when a tool handler fails.
 */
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

function missingMcpIdMessage(
  ids: Readonly<Partial<Record<string, McpIdTable>>>,
  values: McpIdArgValues,
  convex: McpConvexCaller,
): Effect.Effect<string | null, McpConvexFailure> {
  const lookups = mcpIdLookups(ids, values);

  if (lookups.length === 0) return Effect.succeed(null);

  return mcpConvexEffect(
    async () => await convex.query(api.mcp.findMissingId, { ids: lookups }),
  ).pipe(
    Effect.map((missing) =>
      missing
        ? `${MCP_ID_ENTITIES[missing.table]} not found (${missing.arg}). Check the id and try again.`
        : null,
    ),
  );
}

/** HTTP status of a reply that carries a tool error: MCP reports it inside a successful response. */
const TOOL_ERROR_STATUS = 200;

type McpToolFailureContext = {
  readonly toolName: string;
  readonly fallbackError: string;
  readonly ids: Readonly<Partial<Record<string, McpIdTable>>>;
  readonly args: unknown;
  readonly convex: McpConvexCaller;
};

const mcpToolCallFailedMessage = Effect.fnUntraced(function* (
  tool: McpToolFailureContext,
  failed: McpConvexCallFailed,
) {
  const idArgs = mcpIdArgValuesSchema.safeParse(tool.args);

  const missingId = yield* Effect.result(
    missingMcpIdMessage(tool.ids, idArgs.success ? idArgs.data : {}, tool.convex),
  );

  if (Result.isSuccess(missingId) && missingId.success !== null) return missingId.success;

  writeServerLog("error", "MCP tool Convex call failed", {
    ...mcpRequestFields(TOOL_ERROR_STATUS),
    tool: tool.toolName,
    idLookupReason: Result.isFailure(missingId) ? missingId.failure.reason : undefined,
    ...mcpConvexFailureFields(failed),
  });

  return tool.fallbackError;
});

function mcpToolCall(
  tool: McpToolFailureContext,
  handle: () => Promise<CallToolResult>,
): Effect.Effect<CallToolResult> {
  return mcpConvexEffect(handle).pipe(
    Effect.catchDefect((cause) =>
      Effect.sync(() => {
        writeServerLog("error", "MCP tool failed unexpectedly", {
          ...mcpRequestFields(TOOL_ERROR_STATUS),
          tool: tool.toolName,
          ...serverErrorFields(cause),
        });

        return mcpToolError(tool.fallbackError);
      }),
    ),
    Effect.catchTags({
      McpConvexRejected: (rejected) => Effect.succeed(mcpToolError(rejected.message)),
      McpConvexCallFailed: (failed) =>
        Effect.map(mcpToolCallFailedMessage(tool, failed), mcpToolError),
    }),
  );
}

/**
 * Define an MCP tool whose registration strips JSON-schema noise and whose handler failures become `isError` tool results.
 *
 * A Convex rejection shows its message; a failed Convex call names a missing id argument or logs and shows the configured fallback; any other thrown error is a defect, logged and answered with the fallback so its message never reaches the client.
 */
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
    register(server, ctx, runEffect) {
      server.registerTool(
        config.name,
        {
          title: config.title,
          description: config.description,
          inputSchema: mcpEmittedSchema<z.input<InputSchema>, z.output<InputSchema>>(
            config.inputSchema,
          ),
          outputSchema: loggingInvalidOutput(config.name, mcpEmittedSchema(config.outputSchema)),
          annotations: config.annotations,
        },
        async (args) =>
          await runEffect(
            mcpToolCall(
              {
                toolName: config.name,
                fallbackError: config.fallbackError,
                ids: config.ids ?? {},
                args,
                convex: ctx.convex,
              },
              async () => await config.handler(args, ctx),
            ),
          ),
      );
    },
  };
}

/**
 * Report whether the caller's role permission and granted scopes both allow the tool.
 */
export function callerCanUseTool(
  caller: McpCallerContext,
  tool: Pick<AnyMcpToolDefinition, "scope" | "permission">,
): boolean {
  return (
    hasPermission(caller.role, tool.permission) &&
    mcpScopeGrants(caller.scopes.join(" "), tool.scope)
  );
}

/**
 * Register only the tools the caller is permitted and scoped to use, running each tool call with `runEffect`.
 */
export function registerAllowedMcpTools(
  server: McpServer,
  tools: readonly AnyMcpToolDefinition[],
  ctx: McpToolExecutionContext,
  runEffect: RunMcpEffect,
): void {
  for (const tool of tools) {
    if (!callerCanUseTool(ctx.caller, tool)) continue;
    tool.register(server, ctx, runEffect);
  }
}
