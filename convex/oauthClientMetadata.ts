"use node";

import { internalAction } from "@/convex/_generated/server";
import {
  CLIENT_METADATA_MAX_BYTES,
  CLIENT_METADATA_TIMEOUT_MS,
  clientMetadataRequestFields,
  clientMetadataResult,
} from "@/convex/lib/oauthClientMetadata";
import type { ClientMetadataResult } from "@/convex/lib/oauthClientMetadata";
import { protectedHttpsFetch } from "@/convex/lib/protectedFetchNode";

/** Internal Node action that fetches an OAuth client metadata resource over protected HTTPS with bounded response size and timeout. */
export const fetchResource = internalAction({
  args: clientMetadataRequestFields,
  returns: clientMetadataResult,
  handler: async (_ctx, { url, method, headers }): Promise<ClientMetadataResult> =>
    await protectedHttpsFetch({
      url,
      method,
      headers,
      maxBytes: CLIENT_METADATA_MAX_BYTES,
      timeoutMs: CLIENT_METADATA_TIMEOUT_MS,
      tooLargeMessage: `The client metadata response is larger than ${CLIENT_METADATA_MAX_BYTES} bytes`,
    }),
});
