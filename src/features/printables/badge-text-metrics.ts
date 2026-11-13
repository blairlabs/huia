import type { Font } from "fontkit";
import {
  BADGE_CJK_FONTS,
  BADGE_FONTS,
  closestBadgeFontWeight,
  type BadgeFontWeight,
} from "@/features/printables/badge-font-assets";

export type BadgeTextStyle = {
  fontFamily: string;
  fontWeight: BadgeFontWeight;
  fontSizePt: number;
};

export type BadgeTextMetrics = {
  widthPt: number;
  ascentPt: number;
  descentPt: number;
  capHeightPt: number;
};

export type BadgeTextMeasurer = (text: string, style: BadgeTextStyle) => BadgeTextMetrics;

export type BadgeTextRequest = {
  fontFamily: string;
  fontWeight: BadgeFontWeight;
  texts: string[];
};

export type FontBytesLoader = (src: string) => Promise<Uint8Array>;

const DEFAULT_BADGE_FONT = BADGE_FONTS[0];

export function badgeFontDefinition(family: string) {
  return BADGE_FONTS.find((font) => font.family === family) ?? DEFAULT_BADGE_FONT;
}

export function resolveBadgeFontFamily(family: string): string {
  return badgeFontDefinition(family).family;
}

export function resolveBadgeFontWeight(family: string, weight: BadgeFontWeight): BadgeFontWeight {
  return closestBadgeFontWeight(resolveBadgeFontFamily(family), weight);
}

function latinFontSources(family: string, weight: BadgeFontWeight): string[] {
  const font = badgeFontDefinition(family);

  return [font.weights[weight], font.latinExtendedWeights[weight]].filter(
    (src): src is string => src !== undefined,
  );
}

function cjkFontSources(weight: BadgeFontWeight): string[] {
  return BADGE_CJK_FONTS.map((font) => font.weights[weight]).filter(
    (src): src is string => src !== undefined,
  );
}

function stackKey(family: string, weight: BadgeFontWeight): string {
  return `${resolveBadgeFontFamily(family)}:${resolveBadgeFontWeight(family, weight)}`;
}

function hasGlyph(fonts: Font[], codePoint: number): boolean {
  return fonts.some((font) => font.hasGlyphForCodePoint(codePoint));
}

function uncoveredCodePoints(fonts: Font[], texts: string[]): number[] {
  const missing = new Set<number>();

  for (const text of texts) {
    for (const char of text) {
      const codePoint = char.codePointAt(0);

      if (codePoint !== undefined && !hasGlyph(fonts, codePoint)) missing.add(codePoint);
    }
  }

  return [...missing];
}

const fetchFontBytes: FontBytesLoader = async (src) => {
  const response = await fetch(src);

  if (!response.ok) throw new Error(`Could not load badge font ${src}: ${response.status}`);

  return new Uint8Array(await response.arrayBuffer());
};

export function createBadgeFontLoader(loadBytes: FontBytesLoader = fetchFontBytes) {
  const fonts = new Map<string, Promise<Font>>();

  function loadFont(src: string): Promise<Font> {
    const cached = fonts.get(src);

    if (cached) return cached;

    const promise = Promise.all([import("fontkit"), loadBytes(src)]).then(([fontkit, bytes]) =>
      fontkit.create(bytes),
    );

    promise.catch(() => fonts.delete(src));
    fonts.set(src, promise);

    return promise;
  }

  async function loadStack(request: BadgeTextRequest): Promise<Font[]> {
    const weight = resolveBadgeFontWeight(request.fontFamily, request.fontWeight);
    const stack = await Promise.all(latinFontSources(request.fontFamily, weight).map(loadFont));

    for (const src of cjkFontSources(weight)) {
      if (uncoveredCodePoints(stack, request.texts).length === 0) break;
      stack.push(await loadFont(src));
    }

    return stack;
  }

  return async function loadMeasurer(requests: BadgeTextRequest[]): Promise<BadgeTextMeasurer> {
    const merged = new Map<string, BadgeTextRequest>();

    for (const request of requests) {
      const key = stackKey(request.fontFamily, request.fontWeight);
      const existing = merged.get(key);

      if (existing) existing.texts.push(...request.texts);
      else merged.set(key, { ...request, texts: [...request.texts] });
    }

    const stacks = new Map(
      await Promise.all(
        [...merged].map(async ([key, request]) => [key, await loadStack(request)] as const),
      ),
    );

    return (text, style) => {
      const stack = stacks.get(stackKey(style.fontFamily, style.fontWeight));

      if (!stack) {
        throw new Error(`Badge font ${style.fontFamily} ${style.fontWeight} was not loaded`);
      }

      return measureText(stack, text, style.fontSizePt);
    };
  };
}

type FontRun = { font: Font; text: string };

function pickFont(stack: Font[], codePoint: number, lastFont: Font | null): Font {
  const candidates = lastFont ? [...stack, lastFont] : stack;

  return candidates.find((font) => font.hasGlyphForCodePoint(codePoint)) ?? stack[0];
}

function fontRuns(stack: Font[], text: string): FontRun[] {
  const runs: FontRun[] = [];
  let lastFont: Font | null = null;

  for (const char of text) {
    const font = pickFont(stack, char.codePointAt(0) ?? 0, lastFont);
    const current = runs.at(-1);

    if (current && current.font === font) current.text += char;
    else runs.push({ font, text: char });

    lastFont = font;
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

export const loadBadgeTextMeasurer = createBadgeFontLoader();
