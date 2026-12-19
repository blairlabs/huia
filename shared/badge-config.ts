import { Data, Result } from "effect";
import { z } from "zod";
import type { RefinementCtx } from "zod";
import { zid } from "convex-helpers/server/zod4";
import {
  MIN_BADGE_MM,
  LOGO_SIZE_MIN_MM,
  MAX_LINE_GAP_MM,
  MIN_LINE_GAP_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
  badgeDimensionsSchema,
  badgeSideLimitsMm,
  paperSizeSchema,
  isBadgeSizeValid,
} from "@/shared/badge-geometry";
import { isValidHexColor, normalizeHexColor } from "@/shared/color";

/** Inclusive lower bound, in points, for a Badge Template line's font size. */
export const LINE_FONT_SIZE_MIN_PT = 1;

/** Inclusive upper bound, in points, for a Badge Template line's font size. */
export const LINE_FONT_SIZE_MAX_PT = 72;

/** Font-size input step in points; validation checks the range, not alignment to this step. */
export const LINE_FONT_SIZE_STEP_PT = 0.5;

/** Maximum lines accepted by the Badge Template schema, including blank rows. */
export const MAX_BADGE_LINES = 12;

/** Maximum UTF-16 length of a trimmed line template, before Participant details are substituted. */
export const MAX_LINE_TEMPLATE_LENGTH = 120;

/** Maximum UTF-16 length of a trimmed font-family name; validation does not check font availability. */
export const MAX_FONT_FAMILY_LENGTH = 80;

/** Initial colour for new lines and normalisation fallback for an empty colour. */
export const DEFAULT_LINE_TEXT_COLOR = "#18181b";

/** Normalisation fallback for a font-family name that is blank after trimming. */
export const DEFAULT_BADGE_FONT_FAMILY = "Geist";

/** Field names used in Badge Template validation messages. */
export const BADGE_FIELD_LABELS = {
  lineGap: "Line gap",
  orgLogoHeight: "Organisation logo height",
  sponsorLogoHeight: "Sponsor logo height",
  customAccentColour: "Custom accent colour",
  lineFontSize: "Line font size",
  lineTextColour: "Line text colour",
} as const;

/** Format a field's allowed range in millimetres without checking a value. */
export function mmRangeError(label: string, min: number, max: number): string {
  return `${label} must be ${min}–${max} mm.`;
}

/** Format a field's allowed range in typographic points without checking a value. */
export function ptRangeError(label: string, min: number, max: number): string {
  return `${label} must be ${min}–${max} pt.`;
}

/** Format a field error requiring a leading `#` and six hex digits. */
export function hexColorError(label: string): string {
  return `${label} must be a #rrggbb hex value.`;
}

/** Format the minimum side and usable short and long sheet limits, in millimetres, for either orientation. */
export function badgeSizeError(
  min: number,
  shortMm: number,
  longMm: number,
  paperSize: string,
): string {
  return `A badge must be at least ${min} mm on each side and fit within ${shortMm} × ${longMm} mm, either way round, on ${paperSize.toUpperCase()}.`;
}

const badgeLinePositionSchema = z.enum(["top", "middle", "bottom"]);

/** Accept the Organisation colour or custom override selector, even when the accent is disabled. */
export const badgeAccentColorSourceSchema = z.enum(["organization", "custom"]);

/** Accepted vertical groups for text lines, in top-to-bottom order. */
export const BADGE_LINE_POSITIONS = badgeLinePositionSchema.options;

/** Schema-derived values used to check whether a selection is an accepted accent colour source. */
export const BADGE_ACCENT_COLOR_SOURCES = badgeAccentColorSourceSchema.options;

const badgeLineFontWeightSchema = z.union([
  z.literal(400),
  z.literal(500),
  z.literal(600),
  z.literal(700),
]);

/** Vertical text group on a Badge; `order` controls sequence within the group. */
export type BadgeLinePosition = z.infer<typeof badgeLinePositionSchema>;

/** Selects the Organisation accent or a custom override when the accent is enabled. */
export type BadgeAccentColorSource = z.infer<typeof badgeAccentColorSourceSchema>;

/** Numeric font weights accepted by the template, not a guarantee that a face is available. */
export type BadgeLineFontWeight = z.infer<typeof badgeLineFontWeightSchema>;

/** Validate one line's shape and allowed position and weight; the template schema checks line content and ID uniqueness. */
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

/** A line recipe before Participant details are substituted, with font size in points. */
export type BadgeLine = z.infer<typeof badgeLineSchema>;

/** Validate the editable Badge Template fields and their cross-field rules without normalising them. */
export const badgeConfigSchema = z
  .object({
    paperSize: paperSizeSchema,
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

/** Adds a string `eventId` to template validation. Convex checks the ID's table; the mutation checks Event access. */
export const saveTemplateArgsSchema = badgeConfigSchema.extend({
  eventId: zid("events"),
});

/** Editable Badge Template settings, separate from Event identity and uploaded logo assets. */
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

/**
 * Refine shape-checked settings without mutating them. Check logo heights even when hidden and
 * require a hex override only for an enabled custom accent. After reporting a blank or duplicate
 * trimmed ID, skip the remaining checks for that line. At least one line that passes the ID check
 * needs nonblank template text before substitution.
 */
export function validateBadgeConfig(config: BadgeConfig, ctx: RefinementCtx) {
  if (!isBadgeSizeValid(config)) {
    const limits = badgeSideLimitsMm(config.paperSize);

    ctx.addIssue({
      code: "custom",
      message: badgeSizeError(MIN_BADGE_MM, limits.shortMm, limits.longMm, config.paperSize),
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

/** Return Zod issues from the full Badge Template schema, or an empty array if it passes. */
export function badgeConfigIssues(config: BadgeConfig) {
  const result = badgeConfigSchema.safeParse(config);

  return result.success ? [] : result.error.issues;
}

/** Return the first schema issue's message in validation order, or `null` if there are no issues. */
export function firstBadgeConfigError(config: BadgeConfig): string | null {
  return badgeConfigIssues(config)[0]?.message ?? null;
}

/**
 * Map each dot-separated path to its first issue, using indices such as `lines.0.id`.
 * The joint size issue is keyed to `badge.widthMm` even when height is the failing side.
 */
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

/** Failure returned when a retained Badge Template colour is not a full `#rrggbb` hex value. */
export class BadgeConfigColorError extends Data.TaggedError("BadgeConfigColorError")<{
  readonly operation: "normalizeBadgeConfig";
  readonly reason: "InvalidHexColor";
  readonly path: readonly (string | number)[];
  readonly message: string;
  readonly cause: unknown;
}> {}

function normalizeBadgeColor(
  value: string,
  path: readonly (string | number)[],
  label: string,
): Result.Result<string, BadgeConfigColorError> {
  return Result.mapError(
    normalizeHexColor(value),
    (cause) =>
      new BadgeConfigColorError({
        operation: "normalizeBadgeConfig",
        reason: "InvalidHexColor",
        path,
        message: hexColorError(label),
        cause,
      }),
  );
}

function normalizeLines(lines: BadgeLine[]) {
  const retained = [];

  for (const [index, line] of lines.entries()) {
    const template = line.template.trim();

    if (template.length === 0) continue;

    const textColor = normalizeBadgeColor(
      line.textColor || DEFAULT_LINE_TEXT_COLOR,
      ["lines", index, "textColor"],
      BADGE_FIELD_LABELS.lineTextColour,
    );

    if (Result.isFailure(textColor)) return Result.fail(textColor.failure);

    retained.push({
      id: line.id.trim() || crypto.randomUUID(),
      template,
      position: line.position,
      fontFamily: normalizeFontFamily(line.fontFamily),
      fontSizePt: normalizeLineFontSizePt(line.fontSizePt),
      fontWeight: line.fontWeight,
      textColor: textColor.success,
      order: Math.round(line.order),
    });
  }

  return Result.succeed(
    retained
      .toSorted((a, b) => a.order - b.order)
      .map((line, index) => Object.assign(line, { order: index })),
  );
}

function normalizeAccent(
  config: BadgeConfig,
): Result.Result<string | undefined, BadgeConfigColorError> {
  if (!config.accentEnabled || config.accentColorSource !== "custom")
    return Result.succeed(undefined);
  const override = config.accentColorOverride;

  if (override === undefined) return Result.succeed(undefined);

  return normalizeBadgeColor(
    override,
    ["accentColorOverride"],
    BADGE_FIELD_LABELS.customAccentColour,
  );
}

/**
 * Prepare a Badge Template for saving or export; this does not replace schema validation.
 * Round badge sides and logo heights to whole millimetres, line gap to tenths of a millimetre,
 * and font size to tenths of a point before clamping. Drop blank templates, generate missing line
 * IDs, and renumber from zero after sorting by rounded order, preserving input order on ties.
 * Lowercase colours. Discard other accent overrides and do not fill a missing custom override.
 *
 * @returns The normalised Badge Template, or `BadgeConfigColorError` for the first invalid colour on an enabled custom override or a retained line, checking the override first and stopping at the first failure.
 */
export function normalizeBadgeConfig(config: BadgeConfig) {
  const colors = Result.flatMap(normalizeAccent(config), (accentColorOverride) =>
    Result.map(normalizeLines(config.lines), (lines) => ({ accentColorOverride, lines })),
  );

  return Result.map(colors, ({ accentColorOverride, lines }) => ({
    paperSize: config.paperSize,
    badge: {
      widthMm: roundBadgeMm(config.badge.widthMm),
      heightMm: roundBadgeMm(config.badge.heightMm),
    },
    orgLogoHeightMm: roundLogoMm(config.orgLogoHeightMm),
    sponsorLogoHeightMm: roundLogoMm(config.sponsorLogoHeightMm),
    showLogo: config.showLogo,
    showSponsorLogos: config.showSponsorLogos,
    accentEnabled: config.accentEnabled,
    accentColorSource: config.accentColorSource,
    accentColorOverride,
    lineGapMm: roundMm(config.lineGapMm),
    lines,
  }));
}
