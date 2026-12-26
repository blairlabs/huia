import type { Font } from "fontkit";
import { Array as Arr, Data, Effect } from "effect";
import { splitGraphemes } from "@/shared/locale";
import {
  BADGE_ARABIC_FONT,
  BADGE_CJK_FONTS,
  BADGE_FONTS,
  closestBadgeFontWeight,
} from "@/features/badges/badge-font-assets";
import type { BadgeLine, BadgeLineFontWeight } from "@/shared/badge-config";
import { shouldNeverHappen } from "@/shared/defects";
import { memoizeSuccesses } from "@/features/badges/memoize-successes";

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

function fontError(
  operation: BadgeFontError["operation"],
  reason: BadgeFontError["reason"],
  src: string,
  cause?: unknown,
): BadgeFontError {
  return new BadgeFontError({ operation, reason, src, cause });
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

type FontStack = [primary: Font, ...fallbacks: Font[]];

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

const fetchFontBytes = Effect.fnUntraced(function* (
  src: string,
): Effect.fn.Return<Uint8Array, BadgeFontError> {
  const response = yield* Effect.tryPromise({
    try: (signal) => fetch(src, { signal }),
    catch: (cause) => fontError("fetchFontBytes", "Network", src, cause),
  });

  if (!response.ok) return yield* fontError("fetchFontBytes", "HttpStatus", src);

  const bytes = yield* Effect.tryPromise({
    try: () => response.arrayBuffer(),
    catch: (cause) => fontError("fetchFontBytes", "Network", src, cause),
  });

  return new Uint8Array(bytes);
});

/**
 * Creates a badge text measurer loader that caches fonts by URL and adds CJK or
 * Arabic font sources only when the requested texts need their glyphs.
 * @returns A loader that succeeds with the measurer, or fails with `BadgeFontError` when a font cannot be fetched or parsed.
 */
export function createBadgeFontLoader(
  loadBytes: (src: string) => Effect.Effect<Uint8Array, BadgeFontError> = fetchFontBytes,
  loadFontkit: () => Promise<{ create: (buffer: Uint8Array) => Font }> = () => import("fontkit"),
) {
  const loadFont = memoizeSuccesses((src) =>
    Effect.gen(function* () {
      const unavailable = (cause: unknown) => fontError("loadFont", "FontUnavailable", src, cause);

      const [bytes, fontkit] = yield* Effect.all(
        [loadBytes(src), Effect.tryPromise({ try: () => loadFontkit(), catch: unavailable })],
        { concurrency: "unbounded" },
      );

      return yield* Effect.try({ try: () => fontkit.create(bytes), catch: unavailable });
    }),
  );

  const loadStack = Effect.fnUntraced(function* (
    request: BadgeTextRequest,
  ): Effect.fn.Return<FontStack, BadgeFontError> {
    const weight = resolveBadgeFontWeight(request.fontFamily, request.fontWeight);

    const latinSources = latinFontSources(request.fontFamily, weight);

    if (!Arr.isArrayNonEmpty(latinSources)) {
      return shouldNeverHappen(
        `Expected a font file for badge font ${request.fontFamily} ${weight}`,
      );
    }

    const stack: FontStack = yield* Effect.forEach(latinSources, loadFont, {
      concurrency: "unbounded",
    });

    for (const src of cjkFontSources(weight)) {
      if (!hasUncoveredText(stack, request.texts, CJK_TEXT)) break;
      stack.push(yield* loadFont(src));
    }

    const arabicSrc = BADGE_ARABIC_FONT.weights[weight];

    if (arabicSrc && hasUncoveredText(stack, request.texts, ARABIC_TEXT))
      stack.push(yield* loadFont(arabicSrc));

    return stack;
  });

  return Effect.fnUntraced(function* (
    requests: BadgeTextRequest[],
  ): Effect.fn.Return<BadgeTextMeasurer, BadgeFontError> {
    const merged = new Map<string, BadgeTextRequest>();

    for (const request of requests) {
      const key = stackKey(request.fontFamily, request.fontWeight);
      const existing = merged.get(key);

      if (existing) existing.texts.push(...request.texts);
      else merged.set(key, { ...request, texts: [...request.texts] });
    }

    const loaded = yield* Effect.forEach(
      merged,
      ([key, request]) =>
        loadStack(request).pipe(Effect.map((loadedFonts) => [key, loadedFonts] as const)),
      { concurrency: "unbounded" },
    );

    const stacks = new Map(loaded);

    function stackFor(style: BadgeTextStyle): FontStack {
      const stack = stacks.get(stackKey(style.fontFamily, style.fontWeight));

      if (!stack) {
        shouldNeverHappen(`Badge font ${style.fontFamily} ${style.fontWeight} was not loaded`);
      }

      return stack;
    }

    return {
      printableText: (text, style) => printableText(stackFor(style), text),
      measure: (text, style) => measureText(stackFor(style), text, style.fontSizePt),
    };
  });
}

type FontRun = { font: Font; text: string };

function pickFont(stack: FontStack, codePoint: number): Font {
  return stack.find((font) => font.hasGlyphForCodePoint(codePoint)) ?? stack[0];
}

function fontRuns(stack: FontStack, text: string): FontRun[] {
  const runs: FontRun[] = [];

  for (const char of text) {
    const font = pickFont(stack, char.codePointAt(0) ?? 0);
    const current = runs.at(-1);

    if (current && current.font === font) current.text += char;
    else runs.push({ font, text: char });
  }

  return runs;
}

function measureText(stack: FontStack, text: string, sizePt: number): BadgeTextMetrics {
  const [primary] = stack;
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
