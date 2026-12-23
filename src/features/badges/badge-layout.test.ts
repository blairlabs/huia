/// <reference types="node" />
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Effect } from "effect";
import { describe, expect, it } from "vite-plus/test";
import { badgeTextRequests, computeBadgeLayout } from "@/features/badges/badge-layout";
import type { BadgeLayout } from "@/features/badges/badge-layout";
import { createBadgeFontLoader } from "@/features/badges/badge-text-metrics";
import type { BadgeTextMeasurer } from "@/features/badges/badge-text-metrics";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeImage,
  BadgeLine,
  BadgeParticipant,
} from "@/features/badges/badge-types";
import { badgeAccentHeightMm, badgeSpacingMm, mmToPt } from "@/shared/badge-geometry";
import { itemAt } from "@/shared/item-at-test-helper";

const PROJECT_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

function readFontBytes(src: string) {
  return Effect.promise(
    async () => new Uint8Array(await readFile(`${PROJECT_ROOT}${src.replace(/^\//u, "")}`)),
  );
}

const loadMeasurerEffect = createBadgeFontLoader(readFontBytes);

function loadMeasurer(requests: Parameters<typeof loadMeasurerEffect>[0]) {
  return Effect.runPromise(loadMeasurerEffect(requests));
}

const WIDE_LOGO: BadgeImage = { src: "logo", widthPx: 400, heightPx: 100 };
const NO_BRANDING: BadgeBranding = { logo: null, sponsorLogos: [] };

function person(name: string, email = "sam@example.com"): BadgeParticipant {
  return { id: name, name, email, answersByKey: {} };
}

function line(overrides: Partial<BadgeLine>): BadgeLine {
  return {
    id: overrides.template ?? "line",
    template: "{{ name }}",
    position: "middle",
    fontFamily: "Geist",
    fontSizePt: 24,
    fontWeight: 600,
    textColor: "#000000",
    order: 0,
    ...overrides,
  };
}

async function layoutFor(
  config: BadgeConfig,
  branding: BadgeBranding,
  participant?: BadgeParticipant,
): Promise<{ layout: BadgeLayout; measure: BadgeTextMeasurer["measure"] }> {
  const measurer = await loadMeasurer(badgeTextRequests(config, [participant]));

  return {
    layout: computeBadgeLayout({ config, branding, participant, measure: measurer }),
    measure: measurer.measure,
  };
}

function capTop(layout: BadgeLayout, measure: BadgeTextMeasurer["measure"], index: number): number {
  const text = itemAt(layout.texts, index);

  return text.baselineY - measure(text.text, { ...text, fontSizePt: text.fontSizePt }).capHeightPt;
}

describe("badge layout", () => {
  it("fits a long name to the content width instead of wrapping", async () => {
    const config = { ...DEFAULT_BADGE_CONFIG, lines: [line({ fontSizePt: 40 })] };
    const name = "Wiremu Te Rangikaheke-Fitzgerald";
    const { layout, measure } = await layoutFor(config, NO_BRANDING, person(name));
    const text = itemAt(layout.texts, 0);
    const width = measure(text.text, text).widthPt;

    expect(text.fontSizePt).toBeLessThan(40);
    const contentWidth = mmToPt(110 - 2 * 8);

    expect(width).toBeLessThanOrEqual(contentWidth);
    expect(width).toBeGreaterThan(contentWidth * 0.995);
  });

  it("keeps a short name at its chosen size", async () => {
    const config = { ...DEFAULT_BADGE_CONFIG, lines: [line({ fontSizePt: 40 })] };
    const { layout } = await layoutFor(config, NO_BRANDING, person("Ana"));

    expect(itemAt(layout.texts, 0).fontSizePt).toBe(40);
  });

  it("measures with the font's kerning, like react-pdf", async () => {
    const { measure } = await loadMeasurer([
      { fontFamily: "Geist", fontWeight: 400, texts: ["AV", "A", "V"] },
    ]);

    const style = { fontFamily: "Geist", fontWeight: 400, fontSizePt: 100 } as const;
    const pair = measure("AV", style).widthPt;
    const apart = measure("A", style).widthPt + measure("V", style).widthPt;

    expect(pair).toBeLessThan(apart);
  });

  it("drops characters no badge font can draw so the PDF never prints a missing glyph", async () => {
    const config = { ...DEFAULT_BADGE_CONFIG, lines: [line({})] };
    const { layout } = await layoutFor(config, NO_BRANDING, person("Zoë 🎉 Smith"));

    expect(itemAt(layout.texts, 0).text).toBe("Zoë Smith");
  });

  it("drops a whole emoji sequence and keeps accents typed as combining marks", async () => {
    const config = { ...DEFAULT_BADGE_CONFIG, lines: [line({})] };
    const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    const thumbsUp = "\u{1F44D}\u{1F3FD}";
    const name = `Rene\u0301e ${family}${thumbsUp} Lee`;
    const { layout } = await layoutFor(config, NO_BRANDING, person(name));

    expect(itemAt(layout.texts, 0).text).toBe("Renée Lee");
  });

  it("collapses whitespace and soft hyphens the way react-pdf lays out a single line", async () => {
    const config = { ...DEFAULT_BADGE_CONFIG, lines: [line({})] };
    const { layout } = await layoutFor(config, NO_BRANDING, person("  Ana\n\tWil\u00ADliams  "));

    expect(itemAt(layout.texts, 0).text).toBe("Ana Williams");
  });

  it("only downloads the CJK fonts for CJK text", async () => {
    const loaded: string[] = [];

    const loadEffect = createBadgeFontLoader((src) => {
      loaded.push(src);

      return readFontBytes(src);
    });

    const load = (requests: Parameters<typeof loadEffect>[0]) =>
      Effect.runPromise(loadEffect(requests));

    await load([{ fontFamily: "Geist", fontWeight: 400, texts: ["Zoë 🎉 Smith"] }]);
    expect(loaded.some((src) => src.includes("noto-sans"))).toBe(false);

    await load([{ fontFamily: "Geist", fontWeight: 400, texts: ["山田太郎"] }]);
    expect(loaded.filter((src) => src.includes("noto-sans"))).toHaveLength(1);
  });

  it("loads the Arabic font only for Arabic text", async () => {
    const loaded: string[] = [];

    const loadEffect = createBadgeFontLoader((src) => {
      loaded.push(src);

      return readFontBytes(src);
    });

    const load = (requests: Parameters<typeof loadEffect>[0]) =>
      Effect.runPromise(loadEffect(requests));

    await load([{ fontFamily: "Geist", fontWeight: 400, texts: ["محمد"] }]);

    expect(loaded.filter((src) => src.includes("noto-sans-arabic"))).toHaveLength(1);
    expect(loaded.filter((src) => src.includes("noto-sans-sc"))).toHaveLength(0);
    expect(loaded.filter((src) => src.includes("noto-sans-jp"))).toHaveLength(0);
    expect(loaded.filter((src) => src.includes("noto-sans-kr"))).toHaveLength(0);
  });

  it("keeps Arabic names in a single-badge layout", async () => {
    const config = { ...DEFAULT_BADGE_CONFIG, lines: [line({})] };
    const { layout, measure } = await layoutFor(config, NO_BRANDING, person("محمد"));
    const text = itemAt(layout.texts, 0);

    expect(text.text).toBe("محمد");
    expect(measure(text.text, text).widthPt).toBeGreaterThan(0);
  });

  it("falls back to the CJK fonts for names the Latin fonts cannot set", async () => {
    const config = { ...DEFAULT_BADGE_CONFIG, lines: [line({})] };
    const { layout, measure } = await layoutFor(config, NO_BRANDING, person("山田太郎"));
    const text = itemAt(layout.texts, 0);
    const metrics = measure(text.text, text);

    expect(metrics.widthPt).toBeCloseTo(4 * 24, 0);
    expect(text.lineTopY).toBeCloseTo(text.baselineY - metrics.ascentPt, 9);
  });

  it("loads and measures every badge font family including WOFF2 and Latin Extended glyphs", async () => {
    for (const fontFamily of ["Geist", "Geist Mono", "Geist Serif"] as const) {
      const config = { ...DEFAULT_BADGE_CONFIG, lines: [line({ fontFamily, fontWeight: 400 })] };
      const { layout, measure } = await layoutFor(config, NO_BRANDING, person("Māori AV"));
      const text = itemAt(layout.texts, 0);
      const metrics = measure(text.text, text);

      expect(text.text).toBe("Māori AV");
      expect(metrics.widthPt).toBeGreaterThan(0);
      expect(metrics.ascentPt).toBeGreaterThan(0);
      expect(metrics.descentPt).toBeGreaterThan(0);
      expect(metrics.capHeightPt).toBeGreaterThan(0);
      expect(text.lineTopY).toBeCloseTo(text.baselineY - metrics.ascentPt, 9);
    }
  });

  it("stacks the logo below the accent and the top lines one spacing below the logo", async () => {
    const config: BadgeConfig = {
      ...DEFAULT_BADGE_CONFIG,
      lines: [line({ template: "Volunteer", position: "top", fontSizePt: 12 })],
    };

    const branding = { ...NO_BRANDING, accentColor: "#ff0000", logo: WIDE_LOGO };
    const { layout, measure } = await layoutFor(config, branding, person("Ana"));
    const spacing = mmToPt(badgeSpacingMm(config.badge));
    const accent = mmToPt(badgeAccentHeightMm(config.badge));
    const logo = layout.orgLogo?.rect;

    expect(layout.accent?.rect.height).toBeCloseTo(accent, 9);
    expect(logo?.y).toBeCloseTo(accent + spacing, 9);
    expect(logo?.height).toBeCloseTo(mmToPt(12), 9);
    expect(logo?.width).toBeCloseTo(mmToPt(48), 9);
    expect((logo?.x ?? 0) * 2 + (logo?.width ?? 0)).toBeCloseTo(layout.widthPt, 9);
    expect(capTop(layout, measure, 0)).toBeCloseTo(
      (logo?.y ?? 0) + (logo?.height ?? 0) + spacing,
      9,
    );
  });

  it("centres the middle lines in the space left between the top and bottom content", async () => {
    const config: BadgeConfig = {
      ...DEFAULT_BADGE_CONFIG,
      lines: [
        line({ template: "{{ name }}", order: 0 }),
        line({ template: "{{ email }}", order: 1, fontSizePt: 14, fontWeight: 400 }),
        line({ template: "Event 2026", position: "bottom", fontSizePt: 12 }),
      ],
    };

    const branding = { ...NO_BRANDING, accentColor: "#ff0000", logo: WIDE_LOGO };
    const { layout, measure } = await layoutFor(config, branding, person("Ana Smith"));
    const spacing = mmToPt(badgeSpacingMm(config.badge));
    const texts = layout.texts.toSorted((a, b) => a.baselineY - b.baselineY);
    const name = itemAt(texts, 0);
    const email = itemAt(texts, 1);
    const footer = itemAt(texts, 2);
    const logo = layout.orgLogo?.rect;
    const regionTop = (logo?.y ?? 0) + (logo?.height ?? 0) + spacing;
    const footerCapTop = footer.baselineY - measure(footer.text, footer).capHeightPt;
    const regionBottom = footerCapTop - spacing;
    const blockTop = name.baselineY - measure(name.text, name).capHeightPt;

    expect(footer.baselineY).toBeCloseTo(layout.heightPt - spacing, 9);
    expect(blockTop - regionTop).toBeCloseTo(regionBottom - email.baselineY, 9);
  });

  it("separates lines by the line gap from the descender to the next cap height", async () => {
    const config: BadgeConfig = {
      ...DEFAULT_BADGE_CONFIG,
      lineGapMm: 2,
      lines: [line({ order: 0 }), line({ template: "{{ email }}", order: 1, fontSizePt: 14 })],
    };

    const { layout, measure } = await layoutFor(config, NO_BRANDING, person("Ana"));
    const first = itemAt(layout.texts, 0);
    const second = itemAt(layout.texts, 1);
    const firstMetrics = measure(first.text, first);
    const secondMetrics = measure(second.text, second);

    expect(second.baselineY - secondMetrics.capHeightPt).toBeCloseTo(
      first.baselineY + firstMetrics.descentPt + mmToPt(2),
      9,
    );
  });

  it("centres each row of sponsor logos on the bottom padding with one spacing between them", async () => {
    const config: BadgeConfig = {
      ...DEFAULT_BADGE_CONFIG,
      showSponsorLogos: true,
      lines: [line({})],
    };

    const sponsorLogos: BadgeImage[] = [
      { src: "a", widthPx: 200, heightPx: 100 },
      { src: "b", widthPx: 100, heightPx: 100 },
      { src: "c", widthPx: 300, heightPx: 100 },
    ];

    const { layout } = await layoutFor(config, { ...NO_BRANDING, sponsorLogos }, person("Ana"));
    const spacing = mmToPt(badgeSpacingMm(config.badge));
    const rects = layout.sponsorLogos.map((logo) => logo.rect);
    const first = itemAt(rects, 0);
    const left = first.x;
    const right = layout.widthPt - (rects.at(-1)?.x ?? 0) - (rects.at(-1)?.width ?? 0);

    expect(rects).toHaveLength(3);
    expect(itemAt(rects, 1).x - (first.x + first.width)).toBeCloseTo(spacing, 9);
    expect(left).toBeCloseTo(right, 9);

    for (const rect of rects) {
      expect(rect.y + rect.height).toBeCloseTo(layout.heightPt - spacing, 9);
      expect(rect.height).toBeCloseTo(mmToPt(12), 9);
    }
  });

  it("keeps every element inside the padding across badge sizes", async () => {
    const sizes = [
      { widthMm: 110, heightMm: 150 },
      { widthMm: 102, heightMm: 76 },
      { widthMm: 86, heightMm: 54 },
      { widthMm: 90, heightMm: 120 },
      { widthMm: 148, heightMm: 105 },
    ];

    for (const size of sizes) {
      const config: BadgeConfig = {
        ...DEFAULT_BADGE_CONFIG,
        badge: size,
        showSponsorLogos: true,
        lines: [
          line({ order: 0, fontSizePt: 32 }),
          line({ template: "{{ email }}", order: 1, fontSizePt: 14, fontWeight: 400 }),
        ],
      };

      const branding: BadgeBranding = {
        accentColor: "#ff0000",
        logo: WIDE_LOGO,
        sponsorLogos: [{ src: "a", widthPx: 300, heightPx: 100 }],
      };

      const { layout, measure } = await layoutFor(
        config,
        branding,
        person("Maximilian Featherstonehaugh", "maximilian.featherstonehaugh@example.com"),
      );

      const spacing = mmToPt(badgeSpacingMm(size));

      for (const text of layout.texts) {
        const { widthPt } = measure(text.text, text);

        expect(text.centerX - widthPt / 2).toBeGreaterThanOrEqual(spacing - 1e-9);
        expect(text.centerX + widthPt / 2).toBeLessThanOrEqual(layout.widthPt - spacing + 1e-9);
      }

      for (const rect of [layout.orgLogo?.rect, ...layout.sponsorLogos.map((logo) => logo.rect)]) {
        expect(rect?.x).toBeGreaterThanOrEqual(spacing - 1e-9);
        expect((rect?.x ?? 0) + (rect?.width ?? 0)).toBeLessThanOrEqual(
          layout.widthPt - spacing + 1e-9,
        );
        expect((rect?.y ?? 0) + (rect?.height ?? 0)).toBeLessThanOrEqual(
          layout.heightPt - spacing + 1e-9,
        );
      }
    }
  });
});
