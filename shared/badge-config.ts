import { z, type RefinementCtx } from "zod";
import { zid } from "convex-helpers/server/zod4";
import {
  MIN_BADGE_MM,
  LOGO_SIZE_MIN_MM,
  MAX_ACCENT_HEIGHT_MM,
  MAX_CONTENT_PADDING_MM,
  MAX_CUT_GUIDE_STROKE_WIDTH_MM,
  MAX_LINE_GAP_MM,
  MAX_LOGO_TEXT_GAP_MM,
  MAX_SHEET_BADGE_GAP_MM,
  MAX_SHEET_MARGIN_MM,
  MAX_SPONSOR_LOGO_GAP_MM,
  MIN_ACCENT_HEIGHT_MM,
  MIN_CONTENT_PADDING_MM,
  MIN_BADGE_CORNER_RADIUS_MM,
  MIN_CUT_GUIDE_STROKE_WIDTH_MM,
  MIN_LINE_GAP_MM,
  MIN_LOGO_TEXT_GAP_MM,
  MIN_SHEET_BADGE_GAP_MM,
  MIN_SHEET_MARGIN_MM,
  MIN_SPONSOR_LOGO_GAP_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
  isBadgeSizeValid,
  maxBadgeCornerRadiusMm,
  maxBadgeHeightMm,
  maxBadgeWidthMm,
} from "./badge-geometry";
import { isValidHexColor, normalizeHexColor } from "./color";
import { applyPrintableKindPreset, PRINTABLE_KINDS } from "./printable-kinds";

export const LINE_FONT_SIZE_MIN_PT = 1;
export const LINE_FONT_SIZE_MAX_PT = 144;
export const LINE_FONT_SIZE_STEP_PT = 0.5;
export const MAX_BADGE_LINES = 12;
export const MAX_LINE_TEMPLATE_LENGTH = 120;
export const MAX_FONT_FAMILY_LENGTH = 80;
export const DEFAULT_LINE_TEXT_COLOR = "#18181b";
export const MIN_FLAG_HEIGHT_MM = 5;
export const MAX_FLAG_HEIGHT_MM = 150;
export const MAX_FLAG_FIELD_KEY_LENGTH = 80;

export const BADGE_FIELD_LABELS = {
  sheetMargin: "Sheet margin",
  sheetBadgeGapX: "Horizontal badge gap",
  sheetBadgeGapY: "Vertical badge gap",
  contentPadding: "Padding",
  lineGap: "Line gap",
  orgLogoHeight: "Organisation logo height",
  orgLogoTextGap: "Organisation logo text gap",
  sponsorLogoHeight: "Sponsor logo height",
  sponsorLogoGap: "Sponsor logo gap",
  sponsorLogoTextGap: "Sponsor logo text gap",
  accentHeight: "Accent height",
  cutGuideStroke: "Line thickness",
  badgeCornerRadius: "Corner radius",
  cutGuideColour: "Cut guide colour",
  customAccentColour: "Custom accent colour",
  lineFontSize: "Line font size",
  flagHeight: "Flag height",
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

const badgeLineFontWeightSchema = z.union([
  z.literal(400),
  z.literal(500),
  z.literal(600),
  z.literal(700),
]);

const linePlacementFields = {
  id: z.string(),
  position: z.enum(["top", "middle", "bottom"]),
  horizontalAlignment: z.enum(["left", "center", "right"]),
  order: z.number(),
};

const textLineSchema = z.object({
  kind: z.literal("text"),
  ...linePlacementFields,
  template: z.string(),
  fontFamily: z.string(),
  fontSizePt: z.number(),
  fontWeight: badgeLineFontWeightSchema,
  textColor: z.string(),
});

const countryFlagLineSchema = z.object({
  kind: z.literal("countryFlag"),
  ...linePlacementFields,
  fieldKey: z.string(),
  heightMm: z.number(),
});

export const badgeLineSchema = z.discriminatedUnion("kind", [
  textLineSchema,
  countryFlagLineSchema,
]);

const badgeDimensionsSchema = z.object({
  widthMm: z.number(),
  heightMm: z.number(),
  cornerRadiusMm: z.number(),
  contentPaddingMm: z.number(),
});

const cutGuidesConfigSchema = z.object({
  enabled: z.boolean(),
  color: z.string(),
  strokeWidthMm: z.number(),
});

export const badgeConfigSchema = z
  .object({
    kind: z.enum(PRINTABLE_KINDS),
    paperSize: z.enum(["a4", "a3"]),
    sheetOrientation: z.enum(["portrait", "landscape"]),
    sheetMarginMm: z.number(),
    sheetBadgeGapXMm: z.number(),
    sheetBadgeGapYMm: z.number(),
    badge: badgeDimensionsSchema,
    orgLogoHeightMm: z.number(),
    orgLogoAlignment: z.enum(["left", "center", "right"]),
    sponsorLogoHeightMm: z.number(),
    sponsorLogoAlignment: z.enum(["left", "center", "right"]),
    showLogo: z.boolean(),
    showSponsorLogos: z.boolean(),
    cutGuides: cutGuidesConfigSchema,
    accentEnabled: z.boolean(),
    accentColorSource: z.enum(["organization", "custom"]),
    accentColorOverride: z.string().optional(),
    accentHeightMm: z.number(),
    lineGapMm: z.number(),
    sponsorLogoGapMm: z.number(),
    orgLogoTextGapMm: z.number(),
    sponsorLogoTextGapMm: z.number(),
    lines: z.array(badgeLineSchema),
  })
  .superRefine(validateBadgeConfig);

export const MAX_PRINTABLE_NAME_LENGTH = 80;

export const saveTemplateArgsSchema = badgeConfigSchema.extend({
  templateId: zid("printableTemplates"),
});

export const createTemplateArgsSchema = badgeConfigSchema.extend({
  eventId: zid("events"),
  name: z.string(),
});

export type BadgeConfigInput = z.infer<typeof badgeConfigSchema>;

export type BadgeLineInput = z.infer<typeof badgeLineSchema>;

type TextLineInput = z.infer<typeof textLineSchema>;

type CountryFlagLineInput = z.infer<typeof countryFlagLineSchema>;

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

export function validateBadgeConfig(config: BadgeConfigInput, ctx: RefinementCtx) {
  if (!isBadgeSizeValid(config)) {
    const maxWidth = maxBadgeWidthMm(
      config.paperSize,
      config.sheetOrientation,
      config.sheetMarginMm,
    );

    const maxHeight = maxBadgeHeightMm(
      config.paperSize,
      config.sheetOrientation,
      config.sheetMarginMm,
    );

    ctx.addIssue({
      code: "custom",
      message: badgeSizeError(MIN_BADGE_MM, maxWidth, maxHeight, config.paperSize),
      path: ["badge", "widthMm"],
    });
  }

  addMmRangeIssue(
    ctx,
    ["sheetMarginMm"],
    BADGE_FIELD_LABELS.sheetMargin,
    config.sheetMarginMm,
    MIN_SHEET_MARGIN_MM,
    MAX_SHEET_MARGIN_MM,
  );
  addMmRangeIssue(
    ctx,
    ["sheetBadgeGapXMm"],
    BADGE_FIELD_LABELS.sheetBadgeGapX,
    config.sheetBadgeGapXMm,
    MIN_SHEET_BADGE_GAP_MM,
    MAX_SHEET_BADGE_GAP_MM,
  );
  addMmRangeIssue(
    ctx,
    ["sheetBadgeGapYMm"],
    BADGE_FIELD_LABELS.sheetBadgeGapY,
    config.sheetBadgeGapYMm,
    MIN_SHEET_BADGE_GAP_MM,
    MAX_SHEET_BADGE_GAP_MM,
  );
  addMmRangeIssue(
    ctx,
    ["badge", "contentPaddingMm"],
    BADGE_FIELD_LABELS.contentPadding,
    config.badge.contentPaddingMm,
    MIN_CONTENT_PADDING_MM,
    MAX_CONTENT_PADDING_MM,
  );
  addMmRangeIssue(
    ctx,
    ["accentHeightMm"],
    BADGE_FIELD_LABELS.accentHeight,
    config.accentHeightMm,
    MIN_ACCENT_HEIGHT_MM,
    MAX_ACCENT_HEIGHT_MM,
  );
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
    ["sponsorLogoGapMm"],
    BADGE_FIELD_LABELS.sponsorLogoGap,
    config.sponsorLogoGapMm,
    MIN_SPONSOR_LOGO_GAP_MM,
    MAX_SPONSOR_LOGO_GAP_MM,
  );
  addMmRangeIssue(
    ctx,
    ["orgLogoTextGapMm"],
    BADGE_FIELD_LABELS.orgLogoTextGap,
    config.orgLogoTextGapMm,
    MIN_LOGO_TEXT_GAP_MM,
    MAX_LOGO_TEXT_GAP_MM,
  );
  addMmRangeIssue(
    ctx,
    ["sponsorLogoTextGapMm"],
    BADGE_FIELD_LABELS.sponsorLogoTextGap,
    config.sponsorLogoTextGapMm,
    MIN_LOGO_TEXT_GAP_MM,
    MAX_LOGO_TEXT_GAP_MM,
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
  addMmRangeIssue(
    ctx,
    ["cutGuides", "strokeWidthMm"],
    BADGE_FIELD_LABELS.cutGuideStroke,
    config.cutGuides.strokeWidthMm,
    MIN_CUT_GUIDE_STROKE_WIDTH_MM,
    MAX_CUT_GUIDE_STROKE_WIDTH_MM,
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

  if (config.cutGuides.enabled && !isValidHexColor(config.cutGuides.color)) {
    ctx.addIssue({
      code: "custom",
      message: hexColorError(BADGE_FIELD_LABELS.cutGuideColour),
      path: ["cutGuides", "color"],
    });
  }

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

    if (line.kind === "countryFlag") {
      validateCountryFlagLine(ctx, line, index);

      return;
    }

    if (line.template.trim().length > 0) printableLines += 1;
    validateTextLine(ctx, line, index);
  });

  if (printableLines === 0) {
    ctx.addIssue({
      code: "custom",
      message: "Add at least one badge line with text.",
      path: ["lines"],
    });
  }
}

function validateTextLine(ctx: RefinementCtx, line: TextLineInput, index: number) {
  const template = line.template.trim();

  if (template.length > MAX_LINE_TEMPLATE_LENGTH) {
    ctx.addIssue({
      code: "custom",
      message: "Badge line templates are too long.",
      path: ["lines", index, "template"],
    });
  }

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
}

function validateCountryFlagLine(ctx: RefinementCtx, line: CountryFlagLineInput, index: number) {
  const fieldKey = line.fieldKey.trim();

  if (!fieldKey) {
    ctx.addIssue({
      code: "custom",
      message: "Choose a Country Participant Field for the flag.",
      path: ["lines", index, "fieldKey"],
    });
  } else if (fieldKey.length > MAX_FLAG_FIELD_KEY_LENGTH) {
    ctx.addIssue({
      code: "custom",
      message: "Flag field is not valid.",
      path: ["lines", index, "fieldKey"],
    });
  }

  addMmRangeIssue(
    ctx,
    ["lines", index, "heightMm"],
    BADGE_FIELD_LABELS.flagHeight,
    line.heightMm,
    MIN_FLAG_HEIGHT_MM,
    MAX_FLAG_HEIGHT_MM,
  );
}

export function badgeConfigIssues(config: BadgeConfigInput) {
  const result = badgeConfigSchema.safeParse(config);

  return result.success ? [] : result.error.issues;
}

export function firstBadgeConfigError(config: BadgeConfigInput): string | null {
  return badgeConfigIssues(config)[0]?.message ?? null;
}

export function badgeConfigIssuesByPath(config: BadgeConfigInput): Map<string, string> {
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

  return trimmed || "IBM Plex Sans";
}

function normalizeLineFontSizePt(fontSizePt: number): number {
  return Math.min(
    LINE_FONT_SIZE_MAX_PT,
    Math.max(LINE_FONT_SIZE_MIN_PT, Math.round(fontSizePt * 10) / 10),
  );
}

function normalizeLine(line: BadgeLineInput): BadgeLineInput | null {
  const placement = {
    id: line.id.trim() || crypto.randomUUID(),
    position: line.position,
    horizontalAlignment: line.horizontalAlignment,
    order: Math.round(line.order),
  };

  if (line.kind === "countryFlag") {
    return {
      kind: "countryFlag",
      ...placement,
      fieldKey: line.fieldKey.trim(),
      heightMm: roundMm(line.heightMm),
    };
  }

  const template = line.template.trim();

  if (template.length === 0) return null;

  return {
    kind: "text",
    ...placement,
    template,
    fontFamily: normalizeFontFamily(line.fontFamily),
    fontSizePt: normalizeLineFontSizePt(line.fontSizePt),
    fontWeight: line.fontWeight,
    textColor: normalizeHexColor(line.textColor || DEFAULT_LINE_TEXT_COLOR),
  };
}

function normalizeLines(lines: BadgeLineInput[]): BadgeLineInput[] {
  return lines
    .flatMap((line) => normalizeLine(line) ?? [])
    .toSorted((a, b) => a.order - b.order)
    .map((line, index) => Object.assign(line, { order: index }));
}

export function countryFlagFieldKeys(lines: BadgeLineInput[]): string[] {
  return [
    ...new Set(lines.flatMap((line) => (line.kind === "countryFlag" ? [line.fieldKey] : []))),
  ];
}

function normalizeAccent(config: BadgeConfigInput) {
  if (!config.accentEnabled || config.accentColorSource !== "custom") return undefined;
  const override = config.accentColorOverride;

  if (override === undefined) return undefined;

  return normalizeHexColor(override);
}

export function normalizeBadgeConfig(config: BadgeConfigInput) {
  const sheetMarginMm = roundMm(config.sheetMarginMm);

  const badge = {
    widthMm: roundBadgeMm(config.badge.widthMm),
    heightMm: roundBadgeMm(config.badge.heightMm),
    cornerRadiusMm: roundMm(config.badge.cornerRadiusMm),
    contentPaddingMm: roundMm(config.badge.contentPaddingMm),
  };

  return applyPrintableKindPreset({
    kind: config.kind,
    paperSize: config.paperSize,
    sheetOrientation: config.sheetOrientation,
    sheetMarginMm,
    sheetBadgeGapXMm: roundMm(config.sheetBadgeGapXMm),
    sheetBadgeGapYMm: roundMm(config.sheetBadgeGapYMm),
    badge,
    orgLogoHeightMm: roundLogoMm(config.orgLogoHeightMm),
    orgLogoAlignment: config.orgLogoAlignment,
    sponsorLogoHeightMm: roundLogoMm(config.sponsorLogoHeightMm),
    sponsorLogoAlignment: config.sponsorLogoAlignment,
    showLogo: config.showLogo,
    showSponsorLogos: config.showSponsorLogos,
    cutGuides: {
      enabled: config.cutGuides.enabled,
      color: normalizeHexColor(config.cutGuides.color),
      strokeWidthMm: roundMm(config.cutGuides.strokeWidthMm),
    },
    accentEnabled: config.accentEnabled,
    accentColorSource: config.accentColorSource,
    accentColorOverride: normalizeAccent(config),
    accentHeightMm: roundMm(config.accentHeightMm),
    lineGapMm: roundMm(config.lineGapMm),
    sponsorLogoGapMm: roundMm(config.sponsorLogoGapMm),
    orgLogoTextGapMm: roundMm(config.orgLogoTextGapMm),
    sponsorLogoTextGapMm: roundMm(config.sponsorLogoTextGapMm),
    lines: normalizeLines(config.lines),
  });
}
