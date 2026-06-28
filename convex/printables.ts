import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireMembership } from "./lib/auth";
import {
  LOGO_SIZE_MIN_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
  MIN_BADGE_MM,
  MIN_CONTENT_PADDING_MM,
  MAX_CONTENT_PADDING_MM,
  MIN_ACCENT_HEIGHT_MM,
  MAX_ACCENT_HEIGHT_MM,
  MIN_LINE_GAP_MM,
  MAX_LINE_GAP_MM,
  MIN_SPONSOR_LOGO_GAP_MM,
  MAX_SPONSOR_LOGO_GAP_MM,
  MIN_LOGO_TEXT_GAP_MM,
  MAX_LOGO_TEXT_GAP_MM,
  MIN_SHEET_MARGIN_MM,
  MAX_SHEET_MARGIN_MM,
  MIN_SHEET_BADGE_GAP_MM,
  MAX_SHEET_BADGE_GAP_MM,
  MIN_CUT_GUIDE_STROKE_WIDTH_MM,
  MAX_CUT_GUIDE_STROKE_WIDTH_MM,
  MIN_CUT_GUIDE_RADIUS_MM,
  MAX_CUT_GUIDE_RADIUS_MM,
  maxBadgeHeightMm,
  maxBadgeWidthMm,
} from "@/convex/lib/badge_geometry";
import { normalizeHexColor } from "@/convex/lib/color";
import { validateImageStorage } from "@/convex/lib/images";
import {
  badgeAccentColorSource,
  badgeHorizontalAlignment,
  badgeLineFontWeight,
  badgeLinePosition,
  sheetOrientation,
} from "./schema";

// Sponsor logos are uploaded full-resolution (no client-side optimisation for
// v1), so allow a larger ceiling than the org logo while still rejecting files
// that are too big.
const SPONSOR_LOGO_MAX_BYTES = 4 * 1024 * 1024;
const MAX_SPONSOR_LOGOS = 10;
const MAX_BADGE_LINES = 12;
const MAX_LINE_TEMPLATE_LENGTH = 120;
const MAX_FONT_FAMILY_LENGTH = 80;
const DEFAULT_LINE_TEXT_COLOR = "#18181b";
const LINE_FONT_SIZE_MIN_MM = 2;
const LINE_FONT_SIZE_MAX_MM = 18;

const paperSize = v.union(v.literal("a4"), v.literal("a3"));
const badgeLine = v.object({
  id: v.string(),
  template: v.string(),
  position: badgeLinePosition,
  horizontalAlignment: badgeHorizontalAlignment,
  fontFamily: v.string(),
  fontSizeMm: v.number(),
  fontWeight: badgeLineFontWeight,
  textColor: v.string(),
  order: v.number(),
});

type BadgeLineInput = {
  id: string;
  template: string;
  position: "top" | "middle" | "bottom";
  horizontalAlignment: "left" | "center" | "right";
  fontFamily: string;
  fontSizeMm: number;
  fontWeight: 400 | 500 | 600 | 700;
  textColor: string;
  order: number;
};
type SponsorLogoInput = {
  storageId: Id<"_storage">;
  order: number;
};

function clampBadgeMm(value: number, max: number): number {
  if (!Number.isFinite(value)) throw new ConvexError("Badge size must be a number");
  return Math.min(max, Math.max(MIN_BADGE_MM, Math.round(value)));
}

function clampLogoMm(value: number, max: number): number {
  if (!Number.isFinite(value)) throw new ConvexError("Logo size must be a number");
  return Math.min(max, Math.max(LOGO_SIZE_MIN_MM, Math.round(value)));
}

function clampMm(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) throw new ConvexError("Measurement must be a number");
  return Math.min(max, Math.max(min, Math.round(value * 10) / 10));
}

function normalizeFontFamily(fontFamily: string): string {
  const trimmed = fontFamily.trim();
  if (!trimmed) return "IBM Plex Sans";
  if (trimmed.length > MAX_FONT_FAMILY_LENGTH) {
    throw new ConvexError("Font family is too long");
  }
  return trimmed;
}

function normalizeLineFontSizeMm(fontSizeMm: number): number {
  if (!Number.isFinite(fontSizeMm)) throw new ConvexError("Line font size must be a number");
  return Math.min(
    LINE_FONT_SIZE_MAX_MM,
    Math.max(LINE_FONT_SIZE_MIN_MM, Math.round(fontSizeMm * 10) / 10),
  );
}

function normalizeLines(lines: BadgeLineInput[]) {
  if (lines.length > MAX_BADGE_LINES) {
    throw new ConvexError(`You can add at most ${MAX_BADGE_LINES} badge lines`);
  }
  const seenIds = new Set<string>();
  return lines
    .map((line) => {
      const id = line.id.trim() || crypto.randomUUID();
      if (seenIds.has(id)) throw new ConvexError("Badge line ids must be unique");
      seenIds.add(id);
      const template = line.template.trim();
      if (template.length > MAX_LINE_TEMPLATE_LENGTH) {
        throw new ConvexError("Badge line templates are too long");
      }
      if (!Number.isFinite(line.order)) throw new ConvexError("Badge line order must be a number");
      return {
        id,
        template,
        position: line.position,
        horizontalAlignment: line.horizontalAlignment,
        fontFamily: normalizeFontFamily(line.fontFamily),
        fontSizeMm: normalizeLineFontSizeMm(line.fontSizeMm),
        fontWeight: line.fontWeight,
        textColor: normalizeHexColor(line.textColor || DEFAULT_LINE_TEXT_COLOR),
        order: Math.round(line.order),
      };
    })
    .filter((line) => line.template.length > 0)
    .sort((a, b) => a.order - b.order)
    .map((line, index) => ({ ...line, order: index }));
}

function normalizeSponsorLogos(logos: SponsorLogoInput[]) {
  if (logos.length > MAX_SPONSOR_LOGOS) {
    throw new ConvexError(`You can add at most ${MAX_SPONSOR_LOGOS} sponsor logos`);
  }
  const seenIds = new Set<Id<"_storage">>();
  return logos
    .map((logo) => {
      if (seenIds.has(logo.storageId)) throw new ConvexError("Sponsor logos must be unique");
      seenIds.add(logo.storageId);
      if (!Number.isFinite(logo.order))
        throw new ConvexError("Sponsor logo order must be a number");
      return {
        storageId: logo.storageId,
        order: Math.round(logo.order),
      };
    })
    .sort((a, b) => a.order - b.order)
    .map((logo, index) => ({ ...logo, order: index }));
}

function normalizeAccent(args: {
  accentEnabled: boolean;
  accentColorSource: "organization" | "custom";
  accentColorOverride?: string;
}) {
  if (!args.accentEnabled || args.accentColorSource !== "custom") return undefined;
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
        normalizeSponsorLogos(template.sponsorLogos).map(async (logo) => {
          const url = await ctx.storage.getUrl(logo.storageId);
          return url ? { ...logo, url } : null;
        }),
      )
    ).filter(
      (logo): logo is { storageId: Id<"_storage">; order: number; url: string } => logo !== null,
    );

    return { ...template, sponsorLogos };
  },
});

export const saveTemplate = mutation({
  args: {
    eventId: v.id("events"),
    paperSize,
    sheetOrientation,
    sheetMarginMm: v.number(),
    sheetBadgeGapXMm: v.number(),
    sheetBadgeGapYMm: v.number(),
    badgeWidthMm: v.number(),
    badgeHeightMm: v.number(),
    orgLogoHeightMm: v.number(),
    orgLogoAlignment: badgeHorizontalAlignment,
    sponsorLogoHeightMm: v.number(),
    sponsorLogoAlignment: badgeHorizontalAlignment,
    showLogo: v.boolean(),
    showSponsorLogos: v.boolean(),
    cutGuides: v.boolean(),
    cutGuideColor: v.string(),
    cutGuideStrokeWidthMm: v.number(),
    cutGuideRadiusMm: v.number(),
    accentEnabled: v.boolean(),
    accentColorSource: badgeAccentColorSource,
    accentColorOverride: v.optional(v.string()),
    contentPaddingMm: v.number(),
    accentHeightMm: v.number(),
    lineGapMm: v.number(),
    sponsorLogoGapMm: v.number(),
    orgLogoTextGapMm: v.number(),
    sponsorLogoTextGapMm: v.number(),
    lines: v.array(badgeLine),
  },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event) throw new ConvexError("Event not found");
    await requireMembership(ctx, event.orgId);

    const sheetMarginMm = clampMm(args.sheetMarginMm, MIN_SHEET_MARGIN_MM, MAX_SHEET_MARGIN_MM);
    const badgeWidthMm = clampBadgeMm(
      args.badgeWidthMm,
      maxBadgeWidthMm(args.paperSize, args.sheetOrientation, sheetMarginMm),
    );
    const badgeHeightMm = clampBadgeMm(
      args.badgeHeightMm,
      maxBadgeHeightMm(args.paperSize, args.sheetOrientation, sheetMarginMm),
    );

    const patch = {
      type: "badge" as const,
      paperSize: args.paperSize,
      sheetOrientation: args.sheetOrientation,
      sheetMarginMm,
      sheetBadgeGapXMm: clampMm(
        args.sheetBadgeGapXMm,
        MIN_SHEET_BADGE_GAP_MM,
        MAX_SHEET_BADGE_GAP_MM,
      ),
      sheetBadgeGapYMm: clampMm(
        args.sheetBadgeGapYMm,
        MIN_SHEET_BADGE_GAP_MM,
        MAX_SHEET_BADGE_GAP_MM,
      ),
      badgeWidthMm,
      badgeHeightMm,
      orgLogoHeightMm: clampLogoMm(args.orgLogoHeightMm, ORG_LOGO_SIZE_MAX_MM),
      orgLogoAlignment: args.orgLogoAlignment,
      sponsorLogoHeightMm: clampLogoMm(args.sponsorLogoHeightMm, SPONSOR_LOGO_SIZE_MAX_MM),
      sponsorLogoAlignment: args.sponsorLogoAlignment,
      showLogo: args.showLogo,
      showSponsorLogos: args.showSponsorLogos,
      cutGuides: args.cutGuides,
      cutGuideColor: normalizeHexColor(args.cutGuideColor),
      cutGuideStrokeWidthMm: clampMm(
        args.cutGuideStrokeWidthMm,
        MIN_CUT_GUIDE_STROKE_WIDTH_MM,
        MAX_CUT_GUIDE_STROKE_WIDTH_MM,
      ),
      cutGuideRadiusMm: clampMm(
        args.cutGuideRadiusMm,
        MIN_CUT_GUIDE_RADIUS_MM,
        Math.min(MAX_CUT_GUIDE_RADIUS_MM, badgeWidthMm / 2, badgeHeightMm / 2),
      ),
      accentEnabled: args.accentEnabled,
      accentColorSource: args.accentColorSource,
      accentColorOverride: normalizeAccent(args),
      contentPaddingMm: clampMm(
        args.contentPaddingMm,
        MIN_CONTENT_PADDING_MM,
        MAX_CONTENT_PADDING_MM,
      ),
      accentHeightMm: clampMm(args.accentHeightMm, MIN_ACCENT_HEIGHT_MM, MAX_ACCENT_HEIGHT_MM),
      lineGapMm: clampMm(args.lineGapMm, MIN_LINE_GAP_MM, MAX_LINE_GAP_MM),
      sponsorLogoGapMm: clampMm(
        args.sponsorLogoGapMm,
        MIN_SPONSOR_LOGO_GAP_MM,
        MAX_SPONSOR_LOGO_GAP_MM,
      ),
      orgLogoTextGapMm: clampMm(args.orgLogoTextGapMm, MIN_LOGO_TEXT_GAP_MM, MAX_LOGO_TEXT_GAP_MM),
      sponsorLogoTextGapMm: clampMm(
        args.sponsorLogoTextGapMm,
        MIN_LOGO_TEXT_GAP_MM,
        MAX_LOGO_TEXT_GAP_MM,
      ),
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
      sponsorLogos: [],
      ...patch,
    });
    return ctx.db.get(id);
  },
});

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
    if (template.sponsorLogos.length >= MAX_SPONSOR_LOGOS) {
      await ctx.storage.delete(storageId);
      await ctx.db.delete(uploadId);
      throw new ConvexError(`You can add at most ${MAX_SPONSOR_LOGOS} sponsor logos`);
    }
    await validateImageStorage(ctx, storageId, SPONSOR_LOGO_MAX_BYTES);
    await ctx.db.patch(uploadId, { claimedStorageId: storageId, updatedAt: Date.now() });
    await ctx.db.patch(template._id, {
      sponsorLogos: normalizeSponsorLogos([
        ...template.sponsorLogos,
        { storageId, order: template.sponsorLogos.length },
      ]),
      updatedAt: Date.now(),
    });
  },
});

export const removeSponsorLogo = mutation({
  args: { eventId: v.id("events"), storageId: v.id("_storage") },
  handler: async (ctx, { eventId, storageId }) => {
    const template = await requireTemplateForMutation(ctx, eventId);
    // Only delete blobs this template owns — never an arbitrary storage id.
    if (!template.sponsorLogos.some((logo) => logo.storageId === storageId)) return;
    await ctx.storage.delete(storageId);
    const upload = await ctx.db
      .query("printableSponsorLogoUploads")
      .withIndex("by_claimed_storage", (q) => q.eq("claimedStorageId", storageId))
      .unique();
    if (upload?.templateId === template._id) await ctx.db.delete(upload._id);
    await ctx.db.patch(template._id, {
      sponsorLogos: normalizeSponsorLogos(
        template.sponsorLogos.filter((logo) => logo.storageId !== storageId),
      ),
      updatedAt: Date.now(),
    });
  },
});

export const reorderSponsorLogos = mutation({
  args: {
    eventId: v.id("events"),
    storageIds: v.array(v.id("_storage")),
  },
  handler: async (ctx, { eventId, storageIds }) => {
    const template = await requireTemplateForMutation(ctx, eventId);
    const currentIds = new Set(template.sponsorLogos.map((logo) => logo.storageId));
    const requestedIds = new Set(storageIds);
    if (currentIds.size !== storageIds.length || requestedIds.size !== storageIds.length) {
      throw new ConvexError("Sponsor logo order is invalid");
    }
    for (const storageId of storageIds) {
      if (!currentIds.has(storageId)) throw new ConvexError("Sponsor logo order is invalid");
    }
    await ctx.db.patch(template._id, {
      sponsorLogos: storageIds.map((storageId, order) => ({ storageId, order })),
      updatedAt: Date.now(),
    });
  },
});
