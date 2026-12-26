"use node";

import * as Effect from "effect/Effect";
import { internalAction } from "@/convex/_generated/server";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import {
  CLIENT_METADATA_MAX_BYTES,
  CLIENT_METADATA_TIMEOUT_MS,
  clientMetadataRequestFields,
  clientMetadataResult,
} from "@/convex/lib/oauthClientMetadata";
import type { ClientMetadataRequest, ClientMetadataResult } from "@/convex/lib/oauthClientMetadata";
import { ProtectedFetch, protectedFetchLayer } from "@/convex/lib/protectedFetch";
import type { ProtectedFetchError } from "@/convex/lib/protectedFetch";
import { casesHandled } from "@/shared/defects";
import { toExactArrayBuffer } from "@/shared/image-bytes";

/**
 * Fetches a client metadata resource through `ProtectedFetch`, within the client metadata byte cap and timeout.
 *
 * @returns The response with any status, or `ProtectedFetchError` when the address is refused, the request fails or times out, or the body is over the cap.
 */
export const fetchClientMetadata = Effect.fn("fetchClientMetadata")(function* ({
  url,
  method,
  headers,
}: ClientMetadataRequest): Effect.fn.Return<
  ClientMetadataResult,
  ProtectedFetchError,
  ProtectedFetch
> {
  const protectedFetch = yield* ProtectedFetch;

  const response = yield* protectedFetch.request({
    url,
    method,
    headers: headers.map(({ name, value }) => [name, value] as const),
    maxBytes: CLIENT_METADATA_MAX_BYTES,
    timeoutMs: CLIENT_METADATA_TIMEOUT_MS,
  });

  return {
    kind: "response",
    status: response.status,
    headers: Object.entries(response.headers).map(([name, value]) => ({ name, value })),
    body: response.body && toExactArrayBuffer(response.body),
  };
});

/** Answers a failed fetch with the message and error code the CIMD plugin's fetch rejects with. */
export function clientMetadataFetchFailure({
  reason,
  code,
  message,
}: ProtectedFetchError): ClientMetadataResult {
  switch (reason) {
    case "TooLarge":
      return {
        kind: "error",
        message: `The client metadata response is larger than ${CLIENT_METADATA_MAX_BYTES} bytes`,
        code: "ERR_PROTECTED_FETCH_TOO_LARGE",
      };
    case "Timeout":
      return { kind: "error", message, code: code ?? "ERR_PROTECTED_FETCH_TIMEOUT" };
    case "AddressRefused":
    case "HostUnresolved":
    case "LookupLimit":
    case "Network":
    case "ReadBody":
      return { kind: "error", message, code };
    default:
      return casesHandled(reason, "Unknown protected fetch failure reason");
  }
}

/** Internal Node action that fetches an OAuth client metadata resource over protected HTTPS with bounded response size and timeout. */
export const fetchResource = internalAction({
  args: clientMetadataRequestFields,
  returns: clientMetadataResult,
  handler: async (_ctx, request): Promise<ClientMetadataResult> =>
    await runConvexAction(
      fetchClientMetadata(request).pipe(Effect.provide(protectedFetchLayer)),
      clientMetadataFetchFailure,
    ),
});
