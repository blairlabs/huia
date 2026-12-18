declare module "fontkit" {
  /** Positioning metrics for a laid-out glyph, providing horizontal advance (`xAdvance`) in font design units. */
  export type GlyphPosition = {
    xAdvance: number;
  };

  /** Layout output from `Font.layout`, containing ordered `GlyphPosition` entries for the shaped text. */
  export type GlyphRun = {
    positions: GlyphPosition[];
  };

  /** Parsed font face metrics, glyph coverage check, and text-shaping `layout` method. */
  export type Font = {
    unitsPerEm: number;
    ascent: number;
    descent: number;
    capHeight: number;
    hasGlyphForCodePoint(codePoint: number): boolean;
    layout(
      text: string,
      features?: string[],
      script?: string,
      language?: string,
      direction?: "ltr" | "rtl",
    ): GlyphRun;
  };

  /** Parses font bytes. For a collection, a nonempty `postscriptName` selects a face; otherwise the collection is returned. */
  export function create(buffer: Uint8Array, postscriptName?: string): Font;
}
