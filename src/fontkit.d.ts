declare module "fontkit" {
  export type GlyphPosition = {
    xAdvance: number;
  };

  export type GlyphRun = {
    positions: GlyphPosition[];
  };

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

  export function create(buffer: Uint8Array, postscriptName?: string): Font;
}
