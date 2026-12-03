import type { GenericCtx } from "@convex-dev/better-auth";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { v, type Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { DataModel } from "@/convex/_generated/dataModel";

export const CLIENT_METADATA_MAX_BYTES = 64 * 1024;

export const CLIENT_METADATA_TIMEOUT_MS = 5000;

const headerList = v.array(v.object({ name: v.string(), value: v.string() }));

const clientMetadataRequest = v.object({
  url: v.string(),
  method: v.union(v.literal("GET"), v.literal("HEAD")),
  headers: headerList,
});

export const clientMetadataRequestFields = clientMetadataRequest.fields;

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

type ClientMetadataRequest = Infer<typeof clientMetadataRequest>;

export type ClientMetadataResult = Infer<typeof clientMetadataResult>;

export type ClientMetadataTransport = (
  request: ClientMetadataRequest,
) => Promise<ClientMetadataResult>;

class ClientMetadataFetchError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code: string | null) {
    super(message);
    this.name = "ClientMetadataFetchError";
    this.code = code ?? undefined;
  }
}

function requestMethod(request: Request): ClientMetadataRequest["method"] {
  if (request.method === "GET" || request.method === "HEAD") return request.method;

  throw new ClientMetadataFetchError(
    `Client metadata can't be fetched with ${request.method}`,
    null,
  );
}

function untilAborted<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () =>
      reject(
        signal.reason instanceof Error ? signal.reason : new DOMException("Aborted", "AbortError"),
      );

    signal.addEventListener("abort", abort, { once: true });

    pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export function createClientMetadataFetch(
  transport: ClientMetadataTransport,
): ClientMetadataResourceFetch {
  return async (input, init) => {
    const request = new Request(input, init);

    init?.signal?.throwIfAborted();

    const sent = transport({
      url: request.url,
      method: requestMethod(request),
      headers: [...request.headers].map(([name, value]) => ({ name, value })),
    });

    const result = await (init?.signal ? untilAborted(sent, init.signal) : sent);

    if (result.kind === "error") throw new ClientMetadataFetchError(result.message, result.code);

    const headers = new Headers(result.headers.map(({ name, value }) => [name, value]));

    return new Response(result.body, { status: result.status, headers });
  };
}

export function actionClientMetadataTransport(ctx: GenericCtx<DataModel>): ClientMetadataTransport {
  return async (request) => {
    if (!("runAction" in ctx)) {
      return {
        kind: "error",
        message: "Client metadata can only be fetched in an action",
        code: null,
      };
    }

    return await ctx.runAction(internal.oauthClientMetadata.fetchResource, request);
  };
}
