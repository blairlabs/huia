import { describe, expect, it } from "vitest";
import { DEFAULT_BADGE_CONFIG } from "./printable-types";
import type { BadgeConfig } from "./printable-types";
import { normalizeBadgeExportConfig } from "./export-config";

describe("normalizeBadgeExportConfig", () => {
  it("rounds dimensions and lowercases colours the way save does", () => {
    const draft: BadgeConfig = {
      ...DEFAULT_BADGE_CONFIG,
      sheetMarginMm: 10.26,
      sheetBadgeGapXMm: 4.44,
      sheetBadgeGapYMm: 5.55,
      badge: {
        ...DEFAULT_BADGE_CONFIG.badge,
        widthMm: 110.6,
        heightMm: 149.5,
        cornerRadiusMm: 8.36,
        contentPaddingMm: 7.74,
      },
      cutGuides: {
        ...DEFAULT_BADGE_CONFIG.cutGuides,
        color: "#CCCCCC",
        strokeWidthMm: 0.44,
      },
      accentEnabled: true,
      accentColorSource: "custom",
      accentColorOverride: "#AABBCC",
      lines: DEFAULT_BADGE_CONFIG.lines.map((line) =>
        Object.assign({}, line, { textColor: "#ABCDEF" }),
      ),
    };

    const config = normalizeBadgeExportConfig(draft);

    expect(config.sheetMarginMm).toBe(10.3);
    expect(config.sheetBadgeGapXMm).toBe(4.4);
    expect(config.sheetBadgeGapYMm).toBe(5.6);
    expect(config.badge).toEqual({
      widthMm: 111,
      heightMm: 150,
      cornerRadiusMm: 8.4,
      contentPaddingMm: 7.7,
    });
    expect(config.cutGuides).toEqual({
      enabled: true,
      color: "#cccccc",
      strokeWidthMm: 0.4,
    });
    expect(config.accentColorOverride).toBe("#aabbcc");
    expect(config.lines.map((line) => (line.kind === "text" ? line.textColor : null))).toEqual([
      "#abcdef",
      "#abcdef",
      "#abcdef",
    ]);
  });
});
