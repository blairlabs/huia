import type { Font } from "fontkit";
import { Array as Arr, Data, Effect } from "effect";
import { splitGraphemes } from "@/shared/locale";
import {
  BADGE_FALLBACK_FONTS,
  BADGE_EMOJI_FONT_FAMILY,
  BADGE_FONTS,
  badgeLatinExtendedFontFamily,
  closestBadgeFontWeight,
} from "@/features/badges/badge-font-assets";
import type { BadgeLine, BadgeLineFontWeight } from "@/shared/badge-config";
import { shouldNeverHappen } from "@/shared/defects";
import { memoizeSuccesses } from "@/features/badges/memoize-successes";

/** Font family, weight, and size in points for a badge text line. */
export type BadgeTextStyle = Pick<BadgeLine, "fontFamily" | "fontWeight" | "fontSizePt">;

/** The part of a badge text style that picks its font files. */
export type BadgeFontStyle = Pick<BadgeTextStyle, "fontFamily" | "fontWeight">;

/** Consecutive text drawn in one registered PDF font family. */
export type BadgeFontRun = { family: string; text: string };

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
  /** Replaces what no badge font can draw with `[?]` and other whitespace with plain spaces, keeping line breaks. */
  drawableText: (text: string, style: BadgeFontStyle) => string;
  /** `drawableText` on one trimmed line. */
  printableText: (text: string, style: BadgeFontStyle) => string;
  /** Splits drawable text into runs of one registered font family each; empty text has no runs. */
  fontRuns: (text: string, style: BadgeFontStyle) => BadgeFontRun[];
  measure: (text: string, style: BadgeTextStyle) => BadgeTextMetrics;
};

/**
 * Font family and weight plus the texts whose glyph coverage must be loaded.
 */
export type BadgeTextRequest = BadgeFontStyle & {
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

type FontFile = { family: string; src: string };

function latinFontFiles(family: string, weight: BadgeLineFontWeight): FontFile[] {
  const font = badgeFontDefinition(family);

  return [
    { family: font.family, src: font.weights[weight] },
    {
      family: badgeLatinExtendedFontFamily(font.family),
      src: font.latinExtendedWeights[weight],
    },
  ].filter((file): file is FontFile => file.src !== undefined);
}

function stackKey(family: string, weight: BadgeLineFontWeight): string {
  return `${resolveBadgeFontFamily(family)}:${resolveBadgeFontWeight(family, weight)}`;
}

type StackFont = { family: string; font: Font };

type FontStack = [primary: StackFont, ...fallbacks: StackFont[]];

function hasGlyph(stack: StackFont[], codePoint: number): boolean {
  return stack.some(({ font }) => font.hasGlyphForCodePoint(codePoint));
}

const SOFT_HYPHEN = "\u00AD";

/** ASCII, so every primary font can draw it; no badge font has U+25A1 or U+FFFD. */
const MISSING_GLYPH_PLACEHOLDER = "[?]";

/** Every primary font has every printable ASCII character. */
const ASCII_TEXT = /^[\n\u0020-\u007E]*$/u;

const WHITESPACE = /^\s+$/u;

/** Characters Geist lacks, drawn with one of the same shape: the ʻokina, and the two Unicode hyphens. */
function withDrawableLookalikes(text: string): string {
  return text.replaceAll("\u02BB", "\u2018").replaceAll(/[\u2010\u2011]/gu, "-");
}

const LINE_BREAK = /[\n\r\u2028\u2029]/u;

const INVISIBLE = /^\p{Default_Ignorable_Code_Point}$/u;

const VARIATION_SELECTOR = /^\p{Variation_Selector}$/u;

function isDrawable(stack: StackFont[], grapheme: string): boolean {
  return Array.from(grapheme).every(
    (char) => VARIATION_SELECTOR.test(char) || hasGlyph(stack, char.codePointAt(0) ?? 0),
  );
}

function hasUncoveredText(stack: StackFont[], texts: string[], pattern: RegExp): boolean {
  return texts.some(
    (text) =>
      !ASCII_TEXT.test(text) &&
      pattern.test(text) &&
      splitGraphemes(text.normalize("NFC")).some(
        (grapheme) => pattern.test(grapheme) && !isDrawable(stack, grapheme),
      ),
  );
}

function drawableGrapheme(stack: StackFont[], grapheme: string): string {
  if (LINE_BREAK.test(grapheme)) return "\n";

  if (WHITESPACE.test(grapheme)) return " ";

  if (isDrawable(stack, grapheme)) return grapheme;

  const visible = Array.from(grapheme)
    .filter((char) => !INVISIBLE.test(char))
    .join("");

  return isDrawable(stack, visible) ? visible : MISSING_GLYPH_PLACEHOLDER;
}

/** One placeholder stands for a whole run of missing characters, so a long word doesn't fill its line. */
function drawableText(stack: StackFont[], text: string): string {
  if (ASCII_TEXT.test(text)) return text;

  const parts: string[] = [];

  const drawable = withDrawableLookalikes(text.normalize("NFC").replaceAll(SOFT_HYPHEN, ""));

  for (const grapheme of splitGraphemes(drawable)) {
    const part = drawableGrapheme(stack, grapheme);

    if (part !== MISSING_GLYPH_PLACEHOLDER || parts.at(-1) !== part) parts.push(part);
  }

  return parts.join("");
}

function printableText(stack: StackFont[], text: string): string {
  return drawableText(stack, text).replaceAll(/\s+/gu, " ").trim();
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
 * Creates a badge text measurer loader that caches fonts by URL and adds each
 * fallback font only when the requested texts need its glyphs.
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

  const loadStackFont = ({ family, src }: FontFile) =>
    loadFont(src).pipe(Effect.map((font): StackFont => ({ family, font })));

  const loadStack = Effect.fnUntraced(function* (
    request: BadgeTextRequest,
  ): Effect.fn.Return<FontStack, BadgeFontError> {
    const weight = resolveBadgeFontWeight(request.fontFamily, request.fontWeight);

    const latinFiles = latinFontFiles(request.fontFamily, weight);

    if (!Arr.isArrayNonEmpty(latinFiles)) {
      return shouldNeverHappen(
        `Expected a font file for badge font ${request.fontFamily} ${weight}`,
      );
    }

    const stack: FontStack = yield* Effect.forEach(latinFiles, loadStackFont, {
      concurrency: "unbounded",
    });

    for (const { family, script, weights } of BADGE_FALLBACK_FONTS) {
      const src = weights[closestBadgeFontWeight(family, weight)];

      if (src && hasUncoveredText(stack, request.texts, script))
        stack.push(yield* loadStackFont({ family, src }));
    }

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

    function stackFor(style: BadgeFontStyle): FontStack {
      const stack = stacks.get(stackKey(style.fontFamily, style.fontWeight));

      if (!stack) {
        shouldNeverHappen(`Badge font ${style.fontFamily} ${style.fontWeight} was not loaded`);
      }

      return stack;
    }

    return {
      drawableText: (text, style) => drawableText(stackFor(style), text),
      fontRuns: (text, style) =>
        fontRuns(stackFor(style), text).map((run) => ({
          family: run.stackFont.family,
          text: run.text,
        })),
      printableText: (text, style) => printableText(stackFor(style), text),
      measure: (text, style) => measureText(stackFor(style), text, style.fontSizePt),
    };
  });
}

type FontRun = { stackFont: StackFont; text: string };

function fontCovering(stack: FontStack, text: string): StackFont | undefined {
  return stack.find((stackFont) => isDrawable([stackFont], text));
}

/**
 * Picks one font per grapheme, so an emoji sequence joins, and splits a grapheme only when no font has
 * all of it. Whitespace stays in the run before it, except after emoji, whose font has a very wide space.
 */
function fontRuns(stack: FontStack, text: string): FontRun[] {
  if (ASCII_TEXT.test(text)) return text ? [{ stackFont: stack[0], text }] : [];

  const runs: FontRun[] = [];

  function append(stackFont: StackFont, part: string) {
    const current = runs.at(-1);

    if (current && current.stackFont === stackFont) current.text += part;
    else runs.push({ stackFont, text: part });
  }

  for (const grapheme of splitGraphemes(text)) {
    const previous = runs.at(-1)?.stackFont;

    if (WHITESPACE.test(grapheme)) {
      append(
        previous && previous.family !== BADGE_EMOJI_FONT_FAMILY ? previous : stack[0],
        grapheme,
      );
      continue;
    }

    const covering = fontCovering(stack, grapheme);

    if (covering) append(covering, grapheme);
    else for (const char of grapheme) append(fontCovering(stack, char) ?? stack[0], char);
  }

  return runs;
}

function measureText(stack: FontStack, text: string, sizePt: number): BadgeTextMetrics {
  const primary = stack[0].font;
  const runs = fontRuns(stack, text);
  const metricFonts = runs.length > 0 ? runs.map((run) => run.stackFont.font) : [primary];
  let widthPt = 0;
  let ascentPt = 0;
  let descentPt = 0;

  for (const font of metricFonts) {
    const scale = sizePt / font.unitsPerEm;
    ascentPt = Math.max(ascentPt, font.ascent * scale);
    descentPt = Math.max(descentPt, -font.descent * scale);
  }

  for (const run of runs) {
    const { font } = run.stackFont;
    const scale = sizePt / font.unitsPerEm;
    const { positions } = font.layout(run.text, undefined, undefined, undefined, "ltr");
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
