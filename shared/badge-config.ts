import { z, type RefinementCtx } from "zod";
import { zid } from "convex-helpers/server/zod4";
import {
  MIN_BADGE_MM,
  LOGO_SIZE_MIN_MM,
  MAX_LINE_GAP_MM,
  MIN_BADGE_CORNER_RADIUS_MM,
  MIN_LINE_GAP_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
  isBadgeSizeValid,
  maxBadgeCornerRadiusMm,
  maxBadgeHeightMm,
  maxBadgeWidthMm,
} from "./badge-geometry";
import { isValidHexColor, normalizeHexColor } from "./color";

export const LINE_FONT_SIZE_MIN_PT = 1;
export const LINE_FONT_SIZE_MAX_PT = 72;
export const LINE_FONT_SIZE_STEP_PT = 0.5;
export const MAX_BADGE_LINES = 12;
export const MAX_LINE_TEMPLATE_LENGTH = 120;
export const MAX_FONT_FAMILY_LENGTH = 80;
export const DEFAULT_LINE_TEXT_COLOR = "#18181b";
export const DEFAULT_BADGE_FONT_FAMILY = "Geist";

export const BADGE_FIELD_LABELS = {
  lineGap: "Line gap",
  orgLogoHeight: "Organisation logo height",
  sponsorLogoHeight: "Sponsor logo height",
  badgeCornerRadius: "Corner radius",
  customAccentColour: "Custom accent colour",
  lineFontSize: "Line font size",
  lineTextColour: "Line text colour",
} as const;

export function mmRangeError(label: string, min: number, max: number): string {
  return `${label} must be ${min}–${max} mm.`;
}

export function ptRangeError(label: string, min: number, max: number): string {
  return `${label} must be ${min}–${max} pt.`;
}

export function hexColorError(label: string): string {
  return `${label} must be a #rrggbb hex value.`;
}

export function badgeSizeError(
  min: number,
  maxWidth: number,
  maxHeight: number,
  paperSize: string,
): string {
  return `Width must be ${min}–${maxWidth} mm and height ${min}–${maxHeight} mm for ${paperSize.toUpperCase()}.`;
}

const badgeLinePositionSchema = z.enum(["top", "middle", "bottom"]);

const badgeAccentColorSourceSchema = z.enum(["organization", "custom"]);

const badgeLineFontWeightSchema = z.union([
  z.literal(400),
  z.literal(500),
  z.literal(600),
  z.literal(700),
]);

export type BadgeLinePosition = z.infer<typeof badgeLinePositionSchema>;

export type BadgeAccentColorSource = z.infer<typeof badgeAccentColorSourceSchema>;

export type BadgeLineFontWeight = z.infer<typeof badgeLineFontWeightSchema>;

export const badgeLineSchema = z.object({
  id: z.string(),
  template: z.string(),
  position: badgeLinePositionSchema,
  fontFamily: z.string(),
  fontSizePt: z.number(),
  fontWeight: badgeLineFontWeightSchema,
  textColor: z.string(),
  order: z.number(),
});

export type BadgeLine = z.infer<typeof badgeLineSchema>;

const badgeDimensionsSchema = z.object({
  widthMm: z.number(),
  heightMm: z.number(),
  cornerRadiusMm: z.number(),
});

export type BadgeDimensions = z.infer<typeof badgeDimensionsSchema>;

export const badgeConfigSchema = z
  .object({
    paperSize: z.enum(["a4", "a3"]),
    sheetOrientation: z.enum(["portrait", "landscape"]),
    badge: badgeDimensionsSchema,
    orgLogoHeightMm: z.number(),
    sponsorLogoHeightMm: z.number(),
    showLogo: z.boolean(),
    showSponsorLogos: z.boolean(),
    accentEnabled: z.boolean(),
    accentColorSource: badgeAccentColorSourceSchema,
    accentColorOverride: z.string().optional(),
    lineGapMm: z.number(),
    lines: z.array(badgeLineSchema),
  })
  .superRefine(validateBadgeConfig);

export const saveTemplateArgsSchema = badgeConfigSchema.extend({
  eventId: zid("events"),
});

export type BadgeConfig = z.infer<typeof badgeConfigSchema>;

function mmOutOfRange(value: number, min: number, max: number): boolean {
  return !Number.isFinite(value) || value < min || value > max;
}

function addMmRangeIssue(
  ctx: RefinementCtx,
  path: (string | number)[],
  label: string,
  value: number,
  min: number,
  max: number,
) {
  if (mmOutOfRange(value, min, max)) {
    ctx.addIssue({
      code: "custom",
      message: mmRangeError(label, min, max),
      path,
    });
  }
}

function addPtRangeIssue(
  ctx: RefinementCtx,
  path: (string | number)[],
  label: string,
  value: number,
  min: number,
  max: number,
) {
  if (mmOutOfRange(value, min, max)) {
    ctx.addIssue({
      code: "custom",
      message: ptRangeError(label, min, max),
      path,
    });
  }
}

export function validateBadgeConfig(config: BadgeConfig, ctx: RefinementCtx) {
  if (!isBadgeSizeValid(config)) {
    const maxWidth = maxBadgeWidthMm(config.paperSize, config.sheetOrientation);
    const maxHeight = maxBadgeHeightMm(config.paperSize, config.sheetOrientation);

    ctx.addIssue({
      code: "custom",
      message: badgeSizeError(MIN_BADGE_MM, maxWidth, maxHeight, config.paperSize),
      path: ["badge", "widthMm"],
    });
  }

  addMmRangeIssue(
    ctx,
    ["lineGapMm"],
    BADGE_FIELD_LABELS.lineGap,
    config.lineGapMm,
    MIN_LINE_GAP_MM,
    MAX_LINE_GAP_MM,
  );
  addMmRangeIssue(
    ctx,
    ["orgLogoHeightMm"],
    BADGE_FIELD_LABELS.orgLogoHeight,
    config.orgLogoHeightMm,
    LOGO_SIZE_MIN_MM,
    ORG_LOGO_SIZE_MAX_MM,
  );
  addMmRangeIssue(
    ctx,
    ["sponsorLogoHeightMm"],
    BADGE_FIELD_LABELS.sponsorLogoHeight,
    config.sponsorLogoHeightMm,
    LOGO_SIZE_MIN_MM,
    SPONSOR_LOGO_SIZE_MAX_MM,
  );

  const badgeCornerRadiusMax = maxBadgeCornerRadiusMm(config.badge.widthMm, config.badge.heightMm);
  addMmRangeIssue(
    ctx,
    ["badge", "cornerRadiusMm"],
    BADGE_FIELD_LABELS.badgeCornerRadius,
    config.badge.cornerRadiusMm,
    MIN_BADGE_CORNER_RADIUS_MM,
    badgeCornerRadiusMax,
  );

  if (
    config.accentEnabled &&
    config.accentColorSource === "custom" &&
    (config.accentColorOverride === undefined || !isValidHexColor(config.accentColorOverride))
  ) {
    ctx.addIssue({
      code: "custom",
      message: hexColorError(BADGE_FIELD_LABELS.customAccentColour),
      path: ["accentColorOverride"],
    });
  }

  if (config.lines.length > MAX_BADGE_LINES) {
    ctx.addIssue({
      code: "custom",
      message: `You can add at most ${MAX_BADGE_LINES} badge lines.`,
      path: ["lines"],
    });
  }

  const seenLineIds = new Set<string>();
  let printableLines = 0;
  config.lines.forEach((line, index) => {
    const id = line.id.trim();

    if (!id) {
      ctx.addIssue({
        code: "custom",
        message: "Each badge line needs an id.",
        path: ["lines", index, "id"],
      });

      return;
    }

    if (seenLineIds.has(id)) {
      ctx.addIssue({
        code: "custom",
        message: "Badge line ids must be unique.",
        path: ["lines", index, "id"],
      });

      return;
    }

    seenLineIds.add(id);

    const template = line.template.trim();

    if (template.length > MAX_LINE_TEMPLATE_LENGTH) {
      ctx.addIssue({
        code: "custom",
        message: "Badge line templates are too long.",
        path: ["lines", index, "template"],
      });
    }

    if (template.length > 0) printableLines += 1;

    const fontFamily = line.fontFamily.trim();

    if (!fontFamily) {
      ctx.addIssue({
        code: "custom",
        message: "Each badge line needs a font.",
        path: ["lines", index, "fontFamily"],
      });
    } else if (fontFamily.length > MAX_FONT_FAMILY_LENGTH) {
      ctx.addIssue({
        code: "custom",
        message: "Font family is too long.",
        path: ["lines", index, "fontFamily"],
      });
    }

    addPtRangeIssue(
      ctx,
      ["lines", index, "fontSizePt"],
      BADGE_FIELD_LABELS.lineFontSize,
      line.fontSizePt,
      LINE_FONT_SIZE_MIN_PT,
      LINE_FONT_SIZE_MAX_PT,
    );

    if (!isValidHexColor(line.textColor)) {
      ctx.addIssue({
        code: "custom",
        message: hexColorError(BADGE_FIELD_LABELS.lineTextColour),
        path: ["lines", index, "textColor"],
      });
    }
  });

  if (printableLines === 0) {
    ctx.addIssue({
      code: "custom",
      message: "Add at least one badge line with text.",
      path: ["lines"],
    });
  }
}

export function badgeConfigIssues(config: BadgeConfig) {
  const result = badgeConfigSchema.safeParse(config);

  return result.success ? [] : result.error.issues;
}

export function firstBadgeConfigError(config: BadgeConfig): string | null {
  return badgeConfigIssues(config)[0]?.message ?? null;
}

export function badgeConfigIssuesByPath(config: BadgeConfig): Map<string, string> {
  const map = new Map<string, string>();

  for (const issue of badgeConfigIssues(config)) {
    const key = issue.path.join(".");

    if (!map.has(key)) map.set(key, issue.message);
  }

  return map;
}

function roundBadgeMm(value: number): number {
  return Math.round(value);
}

function roundLogoMm(value: number): number {
  return Math.round(value);
}

function roundMm(value: number): number {
  return Math.round(value * 10) / 10;
}

function normalizeFontFamily(fontFamily: string): string {
  const trimmed = fontFamily.trim();

  return trimmed || DEFAULT_BADGE_FONT_FAMILY;
}

function normalizeLineFontSizePt(fontSizePt: number): number {
  return Math.min(
    LINE_FONT_SIZE_MAX_PT,
    Math.max(LINE_FONT_SIZE_MIN_PT, Math.round(fontSizePt * 10) / 10),
  );
}

function normalizeLines(lines: BadgeLine[]) {
  return lines
    .flatMap((line) => {
      const template = line.template.trim();

      if (template.length === 0) return [];

      return [
        {
          id: line.id.trim() || crypto.randomUUID(),
          template,
          position: line.position,
          fontFamily: normalizeFontFamily(line.fontFamily),
          fontSizePt: normalizeLineFontSizePt(line.fontSizePt),
          fontWeight: line.fontWeight,
          textColor: normalizeHexColor(line.textColor || DEFAULT_LINE_TEXT_COLOR),
          order: Math.round(line.order),
        },
      ];
    })
    .toSorted((a, b) => a.order - b.order)
    .map((line, index) => Object.assign(line, { order: index }));
}

function normalizeAccent(config: BadgeConfig) {
  if (!config.accentEnabled || config.accentColorSource !== "custom") return undefined;
  const override = config.accentColorOverride;

  if (override === undefined) return undefined;

  return normalizeHexColor(override);
}

export function normalizeBadgeConfig(config: BadgeConfig) {
  return {
    paperSize: config.paperSize,
    sheetOrientation: config.sheetOrientation,
    badge: {
      widthMm: roundBadgeMm(config.badge.widthMm),
      heightMm: roundBadgeMm(config.badge.heightMm),
      cornerRadiusMm: roundMm(config.badge.cornerRadiusMm),
    },
    orgLogoHeightMm: roundLogoMm(config.orgLogoHeightMm),
    sponsorLogoHeightMm: roundLogoMm(config.sponsorLogoHeightMm),
    showLogo: config.showLogo,
    showSponsorLogos: config.showSponsorLogos,
    accentEnabled: config.accentEnabled,
    accentColorSource: config.accentColorSource,
    accentColorOverride: normalizeAccent(config),
    lineGapMm: roundMm(config.lineGapMm),
    lines: normalizeLines(config.lines),
  };
}
