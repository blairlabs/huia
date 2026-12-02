import { describe, expect, it } from "vite-plus/test";
import { hexToOklch, oklchToHex } from "@/lib/color";
import { contrastRatio, relativeLuminance } from "@/shared/color";
import { deriveDarkAccent, orgAccentCss } from "@/lib/org-accent";
import { THEME_DARK_BACKGROUND, THEME_DARK_CARD } from "@/features/organization/theme-colors";

describe("dark branding accent", () => {
  it("transitions from white through near-black inputs to the usual dark adjustment", () => {
    const ramp = ["#000000", "#010101", "#080808", "#101010", "#181818", "#222222"];
    const colors = ramp.map((accent) => deriveDarkAccent(accent).color);
    const luminances = colors.map(relativeLuminance);

    expect(colors[0]).toBe("#ffffff");
    expect(colors[1]).not.toBe(colors[0]);
    expect(luminances).toEqual(luminances.toSorted((a, b) => b - a));
    expect(contrastRatio("#ffffff", deriveDarkAccent("#010101").color)).toBeLessThan(1.05);
    expect(colors.at(-1)).toBe("#868686");
  });

  it("keeps the hue of saturated blue when lightening it into sRGB", () => {
    const accent = "#0000ff";
    const { color } = deriveDarkAccent(accent);

    expect(hexToOklch(color).l).toBeCloseTo(0.62, 2);
    expect(Math.abs(hexToOklch(color).h - hexToOklch(accent).h)).toBeLessThan(1);
  });

  it.each(["#000000", "#010101", "#18181b", "#135b73", "#0000ff", "#d500ff", "#ffffff"])(
    "keeps %s distinguishable on the page and card and its label readable",
    (accent) => {
      const { color, foreground } = deriveDarkAccent(accent);

      for (const surface of [THEME_DARK_BACKGROUND, THEME_DARK_CARD]) {
        expect(contrastRatio(color, oklchToHex(surface))).toBeGreaterThanOrEqual(3);
      }

      expect(contrastRatio(color, foreground)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("uses the same dark colour and label in the applied theme", () => {
    const accent = "#010101";
    const { color, foreground } = deriveDarkAccent(accent);
    const css = orgAccentCss({ accentColor: accent });

    expect(css).toContain(`:root,.light{--primary:${accent};`);
    expect(css).toContain(`.dark{--primary:${color};--primary-foreground:${foreground};`);
  });
});
