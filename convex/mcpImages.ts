import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { ActionCtx } from "@/convex/_generated/server";
import { memberAction } from "@/convex/lib/functions";
import {
  imageParseFailureMessage,
  parseImageBytes,
  toExactArrayBuffer,
} from "@/shared/image-bytes";
import { EVENT_IMAGE_MAX_BYTES, ICON_MAX_BYTES, LOGO_MAX_BYTES } from "@/shared/limits";

const imageSourceValidator = v.union(
  v.object({ kind: v.literal("url"), url: v.string() }),
  v.object({ kind: v.literal("bytes"), data: v.bytes() }),
);

type ImageSource = Infer<typeof imageSourceValidator>;

async function storeSourceImage(
  ctx: Pick<ActionCtx, "runAction" | "storage">,
  source: ImageSource,
  options: { readonly maxBytes: number; readonly label: string },
): Promise<Id<"_storage">> {
  if (source.kind === "url") {
    return await ctx.runAction(internal.mcpImageFetch.fetchAndStore, {
      url: source.url,
      maxBytes: options.maxBytes,
      label: options.label,
    });
  }

  const parsed = parseImageBytes(new Uint8Array(source.data), options);

  if (!parsed.ok) throw new ConvexError(imageParseFailureMessage(parsed));

  return await ctx.storage.store(
    new Blob([toExactArrayBuffer(parsed.image.bytes)], { type: parsed.image.contentType }),
  );
}

async function storeAndCommitImage(
  ctx: Pick<ActionCtx, "runAction" | "storage">,
  source: ImageSource,
  options: { readonly maxBytes: number; readonly label: string },
  commit: (storageId: Id<"_storage">) => Promise<void>,
): Promise<void> {
  const storageId = await storeSourceImage(ctx, source, options);

  try {
    await commit(storageId);
  } catch (cause) {
    await deleteUncommittedImage(ctx, storageId);
    throw cause;
  }
}

async function deleteUncommittedImage(
  ctx: Pick<ActionCtx, "storage">,
  storageId: Id<"_storage">,
): Promise<void> {
  try {
    await ctx.storage.delete(storageId);
  } catch (cause) {
    console.error("Could not delete an uncommitted MCP image; the stale upload sweep removes it", {
      storageId,
      error: cause,
    });
  }
}

/** Upload an Event image from a URL or raw bytes and replace the Event's stored image, deleting the uploaded blob if committing fails. */
export const setEventImage = memberAction({
  permission: "events:manage",
  args: { eventId: v.id("events"), source: imageSourceValidator },
  returns: v.null(),
  handler: async (ctx, { eventId, source }) => {
    await ctx.runQuery(internal.events.images.assertEditable, { eventId });

    await storeAndCommitImage(
      ctx,
      source,
      { maxBytes: EVENT_IMAGE_MAX_BYTES, label: "Event image" },
      async (storageId) => {
        await ctx.runMutation(internal.events.images.commitImageStorage, { eventId, storageId });
      },
    );

    return null;
  },
});

/** Upload an Organisation icon from a URL or raw bytes and update Branding, deleting the uploaded blob if committing fails. */
export const setOrganizationIcon = memberAction({
  permission: "org:manage",
  args: { source: imageSourceValidator },
  returns: v.null(),
  handler: async (ctx, { source }) => {
    await storeAndCommitImage(
      ctx,
      source,
      { maxBytes: ICON_MAX_BYTES, label: "Organisation icon" },
      async (storageId) => {
        await ctx.runMutation(internal.organizations.commitBrandingImageStorage, {
          field: "icon",
          storageId,
        });
      },
    );

    return null;
  },
});

/** Upload an Organisation logo from a URL or raw bytes and update Branding, deleting the uploaded blob if committing fails. */
export const setOrganizationLogo = memberAction({
  permission: "org:manage",
  args: { source: imageSourceValidator },
  returns: v.null(),
  handler: async (ctx, { source }) => {
    await storeAndCommitImage(
      ctx,
      source,
      { maxBytes: LOGO_MAX_BYTES, label: "Organisation logo" },
      async (storageId) => {
        await ctx.runMutation(internal.organizations.commitBrandingImageStorage, {
          field: "logo",
          storageId,
        });
      },
    );

    return null;
  },
});
