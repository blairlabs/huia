import type { Font } from "fontkit";
import { Data, Result } from "effect";
import { allResultsFailFast } from "@/lib/all-results-fail-fast";
import { splitGraphemes } from "@/lib/format";
import {
  BADGE_ARABIC_FONT,
  BADGE_CJK_FONTS,
  BADGE_FONTS,
  closestBadgeFontWeight,
} from "@/features/badges/badge-font-assets";
import type { BadgeLine, BadgeLineFontWeight } from "@/shared/badge-config";
import { shouldNeverHappen } from "@/shared/defects";

/** Font family, weight, and size in points for a badge text line. */
export type BadgeTextStyle = Pick<BadgeLine, "fontFamily" | "fontWeight" | "fontSizePt">;

/** Measured text dimensions in points. */
export type BadgeTextMetrics = {
  widthPt: number;
  ascentPt: number;
  descentPt: number;
  capHeightPt: number;
};

/**
 * Measures and sanitises badge text against previously loaded font stacks;
 * styles whose stack was not loaded are rejected.
 */
export type BadgeTextMeasurer = {
  printableText: (text: string, style: BadgeTextStyle) => string;
  measure: (text: string, style: BadgeTextStyle) => BadgeTextMetrics;
};

/**
 * Font family and weight plus the texts whose glyph coverage must be loaded.
 */
export type BadgeTextRequest = Pick<BadgeTextStyle, "fontFamily" | "fontWeight"> & {
  texts: string[];
};

/** Expected failure while fetching or parsing a badge font. */
export class BadgeFontError extends Data.TaggedError("BadgeFontError")<{
  readonly operation: "fetchFontBytes" | "loadFont";
  readonly reason: "Network" | "HttpStatus" | "FontUnavailable";
  readonly src: string;
  readonly cause?: unknown;
}> {}

function failFont<A>(
  operation: BadgeFontError["operation"],
  reason: BadgeFontError["reason"],
  src: string,
  cause?: unknown,
): Result.Result<A, BadgeFontError> {
  return Result.fail(new BadgeFontError({ operation, reason, src, cause }));
}

const DEFAULT_BADGE_FONT = BADGE_FONTS[0];

/**
 * Return the font asset definition for a family, falling back to the first
 * badge font when the family is unknown.
 */
export function badgeFontDefinition(family: string) {
  return BADGE_FONTS.find((font) => font.family === family) ?? DEFAULT_BADGE_FONT;
}

/** Return the canonical badge font family, falling back to the default font. */
export function resolveBadgeFontFamily(family: string): string {
  return badgeFontDefinition(family).family;
}

/**
 * Return the available weight closest to the requested one for the resolved
 * family.
 */
export function resolveBadgeFontWeight(
  family: string,
  weight: BadgeLineFontWeight,
): BadgeLineFontWeight {
  return closestBadgeFontWeight(resolveBadgeFontFamily(family), weight);
}

function latinFontSources(family: string, weight: BadgeLineFontWeight): string[] {
  const font = badgeFontDefinition(family);

  return [font.weights[weight], font.latinExtendedWeights[weight]].filter(
    (src): src is string => src !== undefined,
  );
}

function cjkFontSources(weight: BadgeLineFontWeight): string[] {
  return BADGE_CJK_FONTS.map((font) => font.weights[weight]).filter(
    (src): src is string => src !== undefined,
  );
}

function stackKey(family: string, weight: BadgeLineFontWeight): string {
  return `${resolveBadgeFontFamily(family)}:${resolveBadgeFontWeight(family, weight)}`;
}

function hasGlyph(fonts: Font[], codePoint: number): boolean {
  return fonts.some((font) => font.hasGlyphForCodePoint(codePoint));
}

const CJK_TEXT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF00-\uFFEF]/u;

const ARABIC_TEXT = /\p{Script=Arabic}/u;

const SOFT_HYPHEN = "\u00AD";

function codePoints(text: string): number[] {
  const points: number[] = [];

  for (const char of text) points.push(char.codePointAt(0) ?? 0);

  return points;
}

function isDrawable(fonts: Font[], grapheme: string): boolean {
  return codePoints(grapheme).every((codePoint) => hasGlyph(fonts, codePoint));
}

function hasUncoveredText(fonts: Font[], texts: string[], pattern: RegExp): boolean {
  return texts.some((text) =>
    splitGraphemes(text.normalize("NFC")).some(
      (grapheme) => pattern.test(grapheme) && !isDrawable(fonts, grapheme),
    ),
  );
}

function printableText(stack: Font[], text: string): string {
  const drawable = splitGraphemes(text.normalize("NFC").replaceAll(SOFT_HYPHEN, "")).filter(
    (grapheme) => /^\s+$/u.test(grapheme) || isDrawable(stack, grapheme),
  );

  return drawable.join("").replaceAll(/\s+/gu, " ").trim();
}

const fetchFontBytes = async (src: string) => {
  try {
    const response = await fetch(src);

    if (!response.ok) return failFont<Uint8Array>("fetchFontBytes", "HttpStatus", src);

    return Result.succeed(new Uint8Array(await response.arrayBuffer()));
  } catch (cause) {
    return failFont<Uint8Array>("fetchFontBytes", "Network", src, cause);
  }
};

/**
 * Creates a badge text measurer loader that caches fonts by URL and adds CJK or
 * Arabic font sources only when the requested texts need their glyphs.
 * @returns A loader resolving to the measurer, or failing with `BadgeFontError` when a font cannot be fetched or parsed.
 */
export function createBadgeFontLoader(
  loadBytes: (src: string) => Promise<Result.Result<Uint8Array, BadgeFontError>> = fetchFontBytes,
  loadFontkit: () => Promise<{ create: (buffer: Uint8Array) => Font }> = () => import("fontkit"),
) {
  const fonts = new Map<string, Promise<Result.Result<Font, BadgeFontError>>>();

  function loadFont(src: string): Promise<Result.Result<Font, BadgeFontError>> {
    const cached = fonts.get(src);

    if (cached) return cached;

    const promise = (async (): Promise<Result.Result<Font, BadgeFontError>> => {
      const bytes = await loadBytes(src);

      if (Result.isFailure(bytes)) return Result.fail(bytes.failure);

      try {
        const fontkit = await loadFontkit();

        return Result.succeed(fontkit.create(bytes.success));
      } catch (cause) {
        return failFont<Font>("loadFont", "FontUnavailable", src, cause);
      }
    })();

    void promise.then(
      (result) => (Result.isFailure(result) ? fonts.delete(src) : undefined),
      () => fonts.delete(src),
    );
    fonts.set(src, promise);

    return promise;
  }

  async function loadStack(
    request: BadgeTextRequest,
  ): Promise<Result.Result<Font[], BadgeFontError>> {
    const weight = resolveBadgeFontWeight(request.fontFamily, request.fontWeight);

    const latin = await allResultsFailFast(
      latinFontSources(request.fontFamily, weight).map(loadFont),
    );

    if (Result.isFailure(latin)) return Result.fail(latin.failure);

    const stack = [...latin.success];

    for (const src of cjkFontSources(weight)) {
      if (!hasUncoveredText(stack, request.texts, CJK_TEXT)) break;
      const loaded = await loadFont(src);

      if (Result.isFailure(loaded)) return Result.fail(loaded.failure);
      stack.push(loaded.success);
    }

    const arabicSrc = BADGE_ARABIC_FONT.weights[weight];

    if (arabicSrc && hasUncoveredText(stack, request.texts, ARABIC_TEXT)) {
      const loaded = await loadFont(arabicSrc);

      if (Result.isFailure(loaded)) return Result.fail(loaded.failure);
      stack.push(loaded.success);
    }

    return Result.succeed(stack);
  }

  return async function loadMeasurer(
    requests: BadgeTextRequest[],
  ): Promise<Result.Result<BadgeTextMeasurer, BadgeFontError>> {
    const merged = new Map<string, BadgeTextRequest>();

    for (const request of requests) {
      const key = stackKey(request.fontFamily, request.fontWeight);
      const existing = merged.get(key);

      if (existing) existing.texts.push(...request.texts);
      else merged.set(key, { ...request, texts: [...request.texts] });
    }

    const loaded = await allResultsFailFast(
      [...merged].map(async ([key, request]) => {
        const stack = await loadStack(request);

        return Result.map(stack, (loadedFonts) => [key, loadedFonts] as const);
      }),
    );

    if (Result.isFailure(loaded)) return Result.fail(loaded.failure);
    const stacks = new Map(loaded.success);

    function stackFor(style: BadgeTextStyle): Font[] {
      const stack = stacks.get(stackKey(style.fontFamily, style.fontWeight));

      if (!stack) {
        shouldNeverHappen(`Badge font ${style.fontFamily} ${style.fontWeight} was not loaded`);
      }

      return stack;
    }

    return Result.succeed({
      printableText: (text, style) => printableText(stackFor(style), text),
      measure: (text, style) => measureText(stackFor(style), text, style.fontSizePt),
    });
  };
}

type FontRun = { font: Font; text: string };

function pickFont(stack: Font[], codePoint: number): Font {
  return stack.find((font) => font.hasGlyphForCodePoint(codePoint)) ?? stack[0];
}

function fontRuns(stack: Font[], text: string): FontRun[] {
  const runs: FontRun[] = [];

  for (const char of text) {
    const font = pickFont(stack, char.codePointAt(0) ?? 0);
    const current = runs.at(-1);

    if (current && current.font === font) current.text += char;
    else runs.push({ font, text: char });
  }

  return runs;
}

function measureText(stack: Font[], text: string, sizePt: number): BadgeTextMetrics {
  const primary = stack[0];
  const runs = fontRuns(stack, text);
  const metricFonts = runs.length > 0 ? runs.map((run) => run.font) : [primary];
  let widthPt = 0;
  let ascentPt = 0;
  let descentPt = 0;

  for (const font of metricFonts) {
    const scale = sizePt / font.unitsPerEm;
    ascentPt = Math.max(ascentPt, font.ascent * scale);
    descentPt = Math.max(descentPt, -font.descent * scale);
  }

  for (const run of runs) {
    const scale = sizePt / run.font.unitsPerEm;
    const { positions } = run.font.layout(run.text, undefined, undefined, undefined, "ltr");
    widthPt += positions.reduce((sum, position) => sum + position.xAdvance, 0) * scale;
  }

  return {
    widthPt,
    ascentPt,
    descentPt,
    capHeightPt: (primary.capHeight * sizePt) / primary.unitsPerEm,
  };
}

/** Shared badge text measurer loader that fetches font files over HTTP. */
export const loadBadgeTextMeasurer = createBadgeFontLoader();
