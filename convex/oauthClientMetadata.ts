"use node";

import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { internalAction } from "@/convex/_generated/server";
import {
  CLIENT_METADATA_MAX_BYTES,
  CLIENT_METADATA_TIMEOUT_MS,
  clientMetadataRequest,
  clientMetadataResult,
  type ClientMetadataResult,
} from "@/convex/lib/oauthClientMetadata";

async function readCappedBytes(response: Response): Promise<ArrayBuffer | null> {
  const reader = response.body?.getReader();

  if (!reader) return null;

  const chunks: Uint8Array[] = [];
  let size = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) break;

    chunks.push(value);
    size += value.byteLength;

    if (size > CLIENT_METADATA_MAX_BYTES) {
      await reader.cancel();
      break;
    }
  }

  const bytes = new Uint8Array(size);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return bytes.buffer;
}

function errorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) return null;

  return typeof error.code === "string" ? error.code : null;
}

export const fetchResource = internalAction({
  args: clientMetadataRequest,
  returns: clientMetadataResult,
  handler: async (_ctx, { url, method, headers }): Promise<ClientMetadataResult> => {
    try {
      const response = await fetchClientMetadataResource(url, {
        method,
        headers: headers.map(({ name, value }) => [name, value]),
        redirect: "manual",
        signal: AbortSignal.timeout(CLIENT_METADATA_TIMEOUT_MS),
      });

      return {
        kind: "response",
        status: response.status,
        headers: [...response.headers].map(([name, value]) => ({ name, value })),
        body: method === "HEAD" ? null : await readCappedBytes(response),
      };
    } catch (error) {
      return {
        kind: "error",
        message: error instanceof Error ? error.message : "The client metadata fetch failed",
        code: errorCode(error),
      };
    }
  },
});
