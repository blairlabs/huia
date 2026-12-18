"use node";

import { v } from "convex/values";
import type { Id } from "@/convex/_generated/dataModel";
import { internalAction } from "@/convex/_generated/server";
import { fetchProtectedImage } from "@/convex/lib/protectedFetchNode";
import { toExactArrayBuffer } from "@/shared/image-bytes";

/** Download an HTTPS image from a public address, without redirects, within the byte limit and store it in Convex storage, returning its storage ID. */
export const fetchAndStore = internalAction({
  args: {
    url: v.string(),
    maxBytes: v.number(),
    label: v.string(),
  },
  returns: v.id("_storage"),
  handler: async (ctx, { url, maxBytes, label }): Promise<Id<"_storage">> => {
    const image = await fetchProtectedImage({ url, maxBytes, label });

    return await ctx.storage.store(
      new Blob([toExactArrayBuffer(image.bytes)], { type: image.contentType }),
    );
  },
});
