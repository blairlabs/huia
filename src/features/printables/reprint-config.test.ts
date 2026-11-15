import { expect, test } from "vite-plus/test";
import { reprintBadgeConfig } from "@/features/printables/reprint-config";
import { DEFAULT_BADGE_CONFIG } from "@/features/printables/printable-types";

test("a reprint uses an A4 page but keeps the template's badge size and design", () => {
  const template = {
    ...DEFAULT_BADGE_CONFIG,
    paperSize: "a3" as const,
    badge: { widthMm: 100, heightMm: 140 },
    lines: DEFAULT_BADGE_CONFIG.lines.slice(0, 1),
  };

  const config = reprintBadgeConfig(template);

  expect(config.paperSize).toBe("a4");
  expect(config.badge).toEqual(template.badge);
  expect(config.lines).toEqual(template.lines);
});

test("without a template a reprint falls back to the default badge on A4", () => {
  expect(reprintBadgeConfig()).toMatchObject({
    paperSize: "a4",
    badge: DEFAULT_BADGE_CONFIG.badge,
  });
});

test("a badge wider than portrait A4 still reprints on a sideways page", () => {
  const config = reprintBadgeConfig({
    ...DEFAULT_BADGE_CONFIG,
    paperSize: "a3",
    badge: { widthMm: 270, heightMm: 180 },
  });

  expect(config.paperSize).toBe("a4");
});

test("a badge that cannot fit A4 either way is rejected before printing", () => {
  expect(() =>
    reprintBadgeConfig({
      ...DEFAULT_BADGE_CONFIG,
      paperSize: "a3",
      badge: { widthMm: 250, heightMm: 250 },
    }),
  ).toThrow("This badge is too large for an A4 page");
});
