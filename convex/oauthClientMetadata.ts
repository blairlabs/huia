"use node";

import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { z } from "zod";
import { internalAction } from "@/convex/_generated/server";
import {
  CLIENT_METADATA_MAX_BYTES,
  CLIENT_METADATA_TIMEOUT_MS,
  clientMetadataRequestFields,
  clientMetadataResult,
  type ClientMetadataResult,
} from "@/convex/lib/oauthClientMetadata";

class ClientMetadataTooLarge extends Error {
  constructor() {
    super(`The client metadata response is larger than ${CLIENT_METADATA_MAX_BYTES} bytes`);
    this.name = "ClientMetadataTooLarge";
  }
}

async function readCappedBytes(response: Response): Promise<ArrayBuffer | null> {
  const reader = response.body?.getReader();

  if (!reader) return null;

  const bytes = new Uint8Array(CLIENT_METADATA_MAX_BYTES);
  let size = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) return bytes.slice(0, size).buffer;

    if (size + value.byteLength > CLIENT_METADATA_MAX_BYTES) {
      await reader.cancel();

      throw new ClientMetadataTooLarge();
    }

    bytes.set(value, size);
    size += value.byteLength;
  }
}

const coded = z.object({ code: z.string() });

export const fetchResource = internalAction({
  args: clientMetadataRequestFields,
  returns: clientMetadataResult,
  handler: async (_ctx, { url, method, headers }): Promise<ClientMetadataResult> => {
    try {
      const response = await fetchClientMetadataResource(url, {
        method,
        headers: headers.map(({ name, value }) => [name, value]),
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
        code: coded.safeParse(error).data?.code ?? null,
      };
    }
  },
});
