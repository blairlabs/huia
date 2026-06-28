import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireMembership } from "./lib/auth";
import { MIN_BADGE_MM, maxBadgeHeightMm, maxBadgeWidthMm } from "@/convex/lib/badge_geometry";
import { normalizeHexColor } from "@/convex/lib/color";
import { validateImageStorage } from "@/convex/lib/images";
import { badgeAccentMode, badgeLinePosition, badgeLineSize } from "./schema";

// Sponsor logos are uploaded full-resolution (no client-side optimisation for
// v1), so allow a larger ceiling than the org logo while still rejecting files
// that are too big.
const SPONSOR_LOGO_MAX_BYTES = 4 * 1024 * 1024;
const MAX_SPONSOR_LOGOS = 10;
const MAX_BADGE_LINES = 12;
const MAX_LINE_TEMPLATE_LENGTH = 120;
const MAX_FONT_FAMILY_LENGTH = 80;

const paperSize = v.union(v.literal("a4"), v.literal("a3"));
const badgeLine = v.object({
  id: v.string(),
  template: v.string(),
  position: badgeLinePosition,
  size: badgeLineSize,
  order: v.number(),
});

type BadgeLineInput = {
  id: string;
  template: string;
  position: "top" | "middle" | "bottom";
  size: "xs" | "sm" | "md" | "lg" | "xl";
  order: number;
};

function clampBadgeMm(value: number, max: number): number {
  if (!Number.isFinite(value)) throw new ConvexError("Badge size must be a number");
  return Math.min(max, Math.max(MIN_BADGE_MM, Math.round(value)));
}

function normalizeFontFamily(fontFamily: string): string {
  const trimmed = fontFamily.trim();
  if (!trimmed) return "IBM Plex Sans";
  if (trimmed.length > MAX_FONT_FAMILY_LENGTH) {
    throw new ConvexError("Font family is too long");
  }
  return trimmed;
}

// fallow-ignore-next-line complexity
function normalizeLines(lines: BadgeLineInput[]) {
  if (lines.length > MAX_BADGE_LINES) {
    throw new ConvexError(`You can add at most ${MAX_BADGE_LINES} badge lines`);
  }
  const seenIds = new Set<string>();
  return (
    lines
      // fallow-ignore-next-line complexity
      .map((line) => {
        const id = line.id.trim() || crypto.randomUUID();
        if (seenIds.has(id)) throw new ConvexError("Badge line ids must be unique");
        seenIds.add(id);
        const template = line.template.trim();
        if (template.length > MAX_LINE_TEMPLATE_LENGTH) {
          throw new ConvexError("Badge line templates are too long");
        }
        if (!Number.isFinite(line.order))
          throw new ConvexError("Badge line order must be a number");
        return {
          id,
          template,
          position: line.position,
          size: line.size,
          order: Math.round(line.order),
        };
      })
      .filter((line) => line.template.length > 0)
      .sort((a, b) => a.order - b.order)
      .map((line, index) => ({ ...line, order: index }))
  );
}

function normalizeAccent(args: {
  accentMode: "organization" | "custom" | "none";
  accentColorOverride?: string;
}) {
  if (args.accentMode !== "custom") return undefined;
  if (args.accentColorOverride === undefined) {
    throw new ConvexError("Custom accent colour is required");
  }
  return normalizeHexColor(args.accentColorOverride);
}

async function requireTemplateEvent(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<Doc<"events"> | null> {
  const event = await ctx.db.get(eventId);
  if (!event) return null;
  await requireMembership(ctx, event.orgId);
  return event;
}

async function getTemplateForEvent(
  ctx: QueryCtx,
  eventId: Id<"events">,
): Promise<Doc<"printableTemplates"> | null> {
  return ctx.db
    .query("printableTemplates")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .unique();
}

export const getTemplate = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireTemplateEvent(ctx, eventId);
    if (!event) return null;

    const template = await getTemplateForEvent(ctx, eventId);
    if (!template) return null;

    const sponsorLogos = (
      await Promise.all(
        template.sponsorLogoStorageIds.map(async (storageId) => {
          const url = await ctx.storage.getUrl(storageId);
          return url ? { storageId, url } : null;
        }),
      )
    ).filter((logo): logo is { storageId: Id<"_storage">; url: string } => logo !== null);

    return { ...template, sponsorLogos };
  },
});

export const saveTemplate = mutation({
  args: {
    eventId: v.id("events"),
    paperSize,
    badgeWidthMm: v.number(),
    badgeHeightMm: v.number(),
    showLogo: v.boolean(),
    cutGuides: v.boolean(),
    accentMode: badgeAccentMode,
    accentColorOverride: v.optional(v.string()),
    fontFamily: v.string(),
    lines: v.array(badgeLine),
  },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event) throw new ConvexError("Event not found");
    await requireMembership(ctx, event.orgId);

    const patch = {
      type: "badge" as const,
      paperSize: args.paperSize,
      badgeWidthMm: clampBadgeMm(args.badgeWidthMm, maxBadgeWidthMm(args.paperSize)),
      badgeHeightMm: clampBadgeMm(args.badgeHeightMm, maxBadgeHeightMm(args.paperSize)),
      showLogo: args.showLogo,
      cutGuides: args.cutGuides,
      accentMode: args.accentMode,
      accentColorOverride: normalizeAccent(args),
      fontFamily: normalizeFontFamily(args.fontFamily),
      // fallow-ignore-next-line complexity
      lines: normalizeLines(args.lines),
      updatedAt: Date.now(),
    };

    // Return the persisted doc so the client can adopt the normalised values
    // (rounded badge dimensions, lowercased hex, pruned field ids) immediately
    // instead of keeping the raw input until the next reload.
    const existing = await getTemplateForEvent(ctx, args.eventId);
    if (existing) {
      await ctx.db.patch(existing._id, patch);
      return ctx.db.get(existing._id);
    }
    const id = await ctx.db.insert("printableTemplates", {
      eventId: args.eventId,
      sponsorLogoStorageIds: [],
      ...patch,
    });
    return ctx.db.get(id);
  },
});

// fallow-ignore-next-line code-duplication
export const generateSponsorUploadUrl = mutation({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event) throw new ConvexError("Event not found");
    await requireMembership(ctx, event.orgId);
    const template = await getTemplateForEvent(ctx, eventId);
    if (!template) throw new ConvexError("Save the badge template before adding sponsor logos");
    const uploadId = await ctx.db.insert("printableSponsorLogoUploads", {
      orgId: event.orgId,
      eventId,
      templateId: template._id,
      updatedAt: Date.now(),
    });
    return { uploadUrl: await ctx.storage.generateUploadUrl(), uploadId };
  },
});

async function requireTemplateForMutation(
  ctx: MutationCtx,
  eventId: Id<"events">,
): Promise<Doc<"printableTemplates">> {
  const event = await ctx.db.get(eventId);
  if (!event) throw new ConvexError("Event not found");
  await requireMembership(ctx, event.orgId);
  const template = await getTemplateForEvent(ctx, eventId);
  if (!template) throw new ConvexError("Save the badge template before adding sponsor logos");
  return template;
}

// fallow-ignore-next-line code-duplication
export const addSponsorLogo = mutation({
  args: {
    eventId: v.id("events"),
    storageId: v.id("_storage"),
    uploadId: v.id("printableSponsorLogoUploads"),
  },
  handler: async (ctx, { eventId, storageId, uploadId }) => {
    const template = await requireTemplateForMutation(ctx, eventId);
    const upload = await ctx.db.get(uploadId);
    if (
      !upload ||
      upload.eventId !== eventId ||
      upload.templateId !== template._id ||
      upload.claimedStorageId !== undefined
    ) {
      await ctx.storage.delete(storageId);
      throw new ConvexError("Sponsor logo upload is not valid for this template");
    }
    if (template.sponsorLogoStorageIds.length >= MAX_SPONSOR_LOGOS) {
      await ctx.storage.delete(storageId);
      await ctx.db.delete(uploadId);
      throw new ConvexError(`You can add at most ${MAX_SPONSOR_LOGOS} sponsor logos`);
    }
    await validateImageStorage(ctx, storageId, SPONSOR_LOGO_MAX_BYTES);
    await ctx.db.patch(uploadId, { claimedStorageId: storageId, updatedAt: Date.now() });
    await ctx.db.patch(template._id, {
      sponsorLogoStorageIds: [...template.sponsorLogoStorageIds, storageId],
      updatedAt: Date.now(),
    });
  },
});

// fallow-ignore-next-line code-duplication
export const removeSponsorLogo = mutation({
  args: { eventId: v.id("events"), storageId: v.id("_storage") },
  handler: async (ctx, { eventId, storageId }) => {
    const template = await requireTemplateForMutation(ctx, eventId);
    // Only delete blobs this template owns — never an arbitrary storage id.
    if (!template.sponsorLogoStorageIds.includes(storageId)) return;
    await ctx.storage.delete(storageId);
    const upload = await ctx.db
      .query("printableSponsorLogoUploads")
      .withIndex("by_claimed_storage", (q) => q.eq("claimedStorageId", storageId))
      .unique();
    if (upload?.templateId === template._id) await ctx.db.delete(upload._id);
    await ctx.db.patch(template._id, {
      sponsorLogoStorageIds: template.sponsorLogoStorageIds.filter((id) => id !== storageId),
      updatedAt: Date.now(),
    });
  },
});
