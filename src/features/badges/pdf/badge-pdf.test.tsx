// @vitest-environment node
/// <reference types="node" />
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { Document, Font, Page, renderToBuffer } from "@react-pdf/renderer";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { create } from "fontkit";
import {
  BADGE_FALLBACK_FONTS,
  BADGE_FONTS,
  badgeLatinExtendedFontFamily,
} from "@/features/badges/badge-font-assets";
import type { BadgeFontSources } from "@/features/badges/badge-font-assets";
import { badgeTextRequests, computeBadgeLayout } from "@/features/badges/badge-layout";
import { createBadgeFontLoader } from "@/features/badges/badge-text-metrics";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";
import { itemAt } from "@/shared/item-at-test-helper";
import { BadgePdf } from "@/features/badges/pdf/badge-pdf";

const PROJECT_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

function fontPath(src: string): string {
  return `${PROJECT_ROOT}${src.replace(/^\//u, "")}`;
}

function registerFontFamily(family: string, weights: BadgeFontSources) {
  Font.register({
    family,
    fonts: Object.entries(weights).map(([fontWeight, src]) => ({
      src: fontPath(src),
      fontWeight: Number(fontWeight),
    })),
  });
}

const loadMeasurer = createBadgeFontLoader((src) =>
  Effect.promise(async () => new Uint8Array(await readFile(fontPath(src)))),
);

type TrueTypeFont = {
  numGlyphs: number;
  getGlyph: (id: number) => { path: { commands: unknown[] } };
};

function isTrueTypeFont(
  font: ReturnType<typeof create>,
): font is ReturnType<typeof create> & TrueTypeFont {
  return "numGlyphs" in font && "getGlyph" in font;
}

/** Counts outlined glyphs in a PDF's embedded TrueType fonts. Reading an outline throws where the text prints blank. */
function drawnGlyphCount(pdf: Buffer): number {
  const streams = pdf.toString("latin1").matchAll(/FlateDecode\n>>\nstream\n(.*?)\nendstream/gsu);
  let drawn = 0;

  for (const [, stream = ""] of streams) {
    const data = inflateSync(Buffer.from(stream, "latin1"));

    if (data.toString("latin1", 0, 4) !== "true") continue;

    const font = create(data);

    if (!isTrueTypeFont(font)) continue;

    for (let id = 1; id < font.numGlyphs; id += 1) {
      if (font.getGlyph(id).path.commands.length > 0) drawn += 1;
    }
  }

  return drawn;
}

it.effect("prints names in every selectable badge font", () =>
  Effect.gen(function* () {
    for (const font of BADGE_FONTS) {
      registerFontFamily(font.family, font.weights);
      registerFontFamily(badgeLatinExtendedFontFamily(font.family), font.latinExtendedWeights);
    }

    for (const font of BADGE_FALLBACK_FONTS) registerFontFamily(font.family, font.weights);

    for (const font of BADGE_FONTS) {
      for (const name of ["Aroha Ngata", "Māori Zoë Smith"]) {
        const participant = { id: name, name, email: "", answersByKey: {} };

        const config = {
          ...DEFAULT_BADGE_CONFIG,
          lines: [{ ...itemAt(DEFAULT_BADGE_CONFIG.lines, 0), fontFamily: font.family }],
        };

        const measure = yield* loadMeasurer(badgeTextRequests(config, [participant]));

        const layout = computeBadgeLayout({
          config,
          branding: { logo: null, sponsorLogos: [] },
          participant,
          measure,
        });

        const pdf = yield* Effect.promise(() =>
          renderToBuffer(
            <Document>
              <Page>
                <BadgePdf
                  layout={layout}
                  rect={{ x: 0, y: 0, width: layout.widthPt, height: layout.heightPt }}
                />
              </Page>
            </Document>,
          ),
        );

        const letters = new Set(name.replaceAll(" ", ""));

        expect(drawnGlyphCount(pdf), `${name} in ${font.family}`).toBeGreaterThanOrEqual(
          letters.size,
        );
      }
    }
  }),
);
