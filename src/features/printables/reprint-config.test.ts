import { expect, test } from "vitest";
import { reprintBadgeConfig } from "@/features/printables/reprint-config";
import { DEFAULT_BADGE_CONFIG } from "@/features/printables/printable-types";

test("a reprint uses an A4 page but keeps the template's badge size and design", () => {
  const template = {
    ...DEFAULT_BADGE_CONFIG,
    paperSize: "a3" as const,
    sheetOrientation: "landscape" as const,
    badge: { widthMm: 100, heightMm: 140, cornerRadiusMm: 6, contentPaddingMm: 7 },
    lines: DEFAULT_BADGE_CONFIG.lines.slice(0, 1),
  };

  const config = reprintBadgeConfig(template);

  expect(config.paperSize).toBe("a4");
  expect(config.sheetOrientation).toBe("portrait");
  expect(config.badge).toEqual(template.badge);
  expect(config.lines).toEqual(template.lines);
});

test("without a template a reprint falls back to the default badge on A4", () => {
  const config = reprintBadgeConfig();

  expect(config).toMatchObject({
    paperSize: "a4",
    sheetOrientation: "portrait",
    badge: DEFAULT_BADGE_CONFIG.badge,
  });
});

test("a badge too tall for portrait A4 turns the page sideways", () => {
  const config = reprintBadgeConfig({
    ...DEFAULT_BADGE_CONFIG,
    paperSize: "a3",
    sheetOrientation: "landscape",
    badge: { widthMm: 270, heightMm: 180, cornerRadiusMm: 6, contentPaddingMm: 8 },
  });

  expect(config.paperSize).toBe("a4");
  expect(config.sheetOrientation).toBe("landscape");
});

test("a badge that cannot fit A4 either way is rejected before printing", () => {
  expect(() =>
    reprintBadgeConfig({
      ...DEFAULT_BADGE_CONFIG,
      paperSize: "a3",
      sheetOrientation: "landscape",
      badge: { widthMm: 250, heightMm: 250, cornerRadiusMm: 6, contentPaddingMm: 8 },
    }),
  ).toThrow("This badge is too large for an A4 page");
});
