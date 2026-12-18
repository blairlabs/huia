import { defineTable } from "convex/server";
import { v } from "convex/values";
import { zodToConvex } from "convex-helpers/server/zod4";
import { badgeAccentColorSourceSchema, badgeLineSchema } from "@/shared/badge-config";
import { badgeDimensionsSchema, paperSizeSchema } from "@/shared/badge-geometry";

/** Table definition for per-Event Badge Templates, including sheet layout, badge dimensions, text lines, accent styling, and Sponsor logos. */
export const badgeTables = {
  badgeTemplates: defineTable({
    eventId: v.id("events"),
    paperSize: zodToConvex(paperSizeSchema),
    badge: zodToConvex(badgeDimensionsSchema),
    orgLogoHeightMm: v.number(),
    sponsorLogoHeightMm: v.number(),
    showLogo: v.boolean(),
    showSponsorLogos: v.boolean(),
    accentEnabled: v.boolean(),
    accentColorSource: zodToConvex(badgeAccentColorSourceSchema),
    accentColorOverride: v.optional(v.string()),
    lineGapMm: v.number(),
    lines: v.array(zodToConvex(badgeLineSchema)),
    sponsorLogos: v.array(
      v.object({
        storageId: v.id("_storage"),
        order: v.number(),
      }),
    ),
    updatedAt: v.number(),
  }).index("by_event", ["eventId"]),
};
