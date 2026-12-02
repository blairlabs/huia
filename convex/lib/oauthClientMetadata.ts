import type { GenericCtx } from "@convex-dev/better-auth";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { v, type Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { DataModel } from "@/convex/_generated/dataModel";

export const CLIENT_METADATA_MAX_BYTES = 64 * 1024;

export const CLIENT_METADATA_TIMEOUT_MS = 5000;

const headerList = v.array(v.object({ name: v.string(), value: v.string() }));

export const clientMetadataRequest = {
  url: v.string(),
  method: v.union(v.literal("GET"), v.literal("HEAD")),
  headers: headerList,
};

export const clientMetadataResult = v.union(
  v.object({
    kind: v.literal("response"),
    status: v.number(),
    headers: headerList,
    body: v.union(v.bytes(), v.null()),
  }),
  v.object({
    kind: v.literal("error"),
    message: v.string(),
    code: v.union(v.string(), v.null()),
  }),
);

export type ClientMetadataResult = Infer<typeof clientMetadataResult>;

class ClientMetadataFetchError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code: string | null) {
    super(message);
    this.name = "ClientMetadataFetchError";
    this.code = code ?? undefined;
  }
}

function requestMethod(request: Request): "GET" | "HEAD" {
  if (request.method === "GET" || request.method === "HEAD") return request.method;

  throw new ClientMetadataFetchError(`Client metadata can't be fetched with ${request.method}`, null);
}

export function toClientMetadataResponse(result: ClientMetadataResult): Response {
  if (result.kind === "error") throw new ClientMetadataFetchError(result.message, result.code);

  const headers = new Headers(result.headers.map(({ name, value }) => [name, value]));

  return new Response(result.body, { status: result.status, headers });
}

export function createClientMetadataFetch(ctx: GenericCtx<DataModel>): ClientMetadataResourceFetch {
  return async (input, init) => {
    if (!("runAction" in ctx)) {
      throw new ClientMetadataFetchError("Client metadata can only be fetched in an action", null);
    }

    const request = new Request(input, init);

    const result = await ctx.runAction(internal.oauthClientMetadata.fetchResource, {
      url: request.url,
      method: requestMethod(request),
      headers: [...request.headers].map(([name, value]) => ({ name, value })),
    });

    return toClientMetadataResponse(result);
  };
}
