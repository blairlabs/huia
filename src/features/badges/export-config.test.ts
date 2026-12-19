import { describe, expect, it } from "vite-plus/test";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";
import type { BadgeConfig } from "@/features/badges/badge-types";
import { normalizeBadgeExportConfig } from "@/features/badges/export-config";

describe("normalizeBadgeExportConfig", () => {
  it("rounds dimensions and lowercases colours the way save does", () => {
    const draft: BadgeConfig = {
      ...DEFAULT_BADGE_CONFIG,
      lineGapMm: 1.55,
      badge: {
        ...DEFAULT_BADGE_CONFIG.badge,
        widthMm: 110.6,
        heightMm: 149.5,
      },
      accentEnabled: true,
      accentColorSource: "custom",
      accentColorOverride: "#AABBCC",
      lines: DEFAULT_BADGE_CONFIG.lines.map((line) =>
        Object.assign({}, line, { textColor: "#ABCDEF" }),
      ),
    };

    const config = normalizeBadgeExportConfig(draft);

    expect(config.lineGapMm).toBe(1.6);
    expect(config.badge).toEqual({
      widthMm: 111,
      heightMm: 150,
    });
    expect(config.accentColorOverride).toBe("#aabbcc");
    expect(config.lines.map((line) => line.textColor)).toEqual(["#abcdef", "#abcdef", "#abcdef"]);
  });

  it("throws a defect for a colour that schema validation should have rejected", () => {
    const draft: BadgeConfig = {
      ...DEFAULT_BADGE_CONFIG,
      lines: DEFAULT_BADGE_CONFIG.lines.map((line) =>
        Object.assign({}, line, { textColor: "red" }),
      ),
    };

    expect(() => normalizeBadgeExportConfig(draft)).toThrow(
      "Badge export config at lines.0.textColor skipped schema validation",
    );
  });
});
