import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { badgeReprintFailureMessage, reprintBadgeConfig } from "@/features/badges/reprint-config";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";

function failureOf<A, E>(result: Result.Result<A, E>): E {
  return Result.match(result, {
    onSuccess: () => {
      throw new Error("Expected failure");
    },
    onFailure: (failure) => failure,
  });
}

test("a reprint uses an A4 page but keeps the template's badge size and design", () => {
  const template = {
    ...DEFAULT_BADGE_CONFIG,
    paperSize: "a3" as const,
    badge: { widthMm: 100, heightMm: 140 },
    lines: DEFAULT_BADGE_CONFIG.lines.slice(0, 1),
  };

  const config = Result.getOrThrow(reprintBadgeConfig(template));

  expect(config.paperSize).toBe("a4");
  expect(config.badge).toEqual(template.badge);
  expect(config.lines).toEqual(template.lines);
});

test("without a template a reprint falls back to the default badge on A4", () => {
  expect(Result.getOrThrow(reprintBadgeConfig())).toMatchObject({
    paperSize: "a4",
    badge: DEFAULT_BADGE_CONFIG.badge,
  });
});

test("a badge wider than portrait A4 still reprints on a sideways page", () => {
  const config = Result.getOrThrow(
    reprintBadgeConfig({
      ...DEFAULT_BADGE_CONFIG,
      paperSize: "a3",
      badge: { widthMm: 270, heightMm: 180 },
    }),
  );

  expect(config.paperSize).toBe("a4");
});

test("a badge that cannot fit A4 either way is rejected before printing", () => {
  const failure = failureOf(
    reprintBadgeConfig({
      ...DEFAULT_BADGE_CONFIG,
      paperSize: "a3",
      badge: { widthMm: 250, heightMm: 250 },
    }),
  );

  expect(failure._tag).toBe("BadgeReprintConfigError");
  expect(failure).toMatchObject({
    operation: "reprintBadgeConfig",
    reason: "TooLargeForA4",
    message: "Badge does not fit an A4 page at 250 × 250 mm",
  });
  expect(badgeReprintFailureMessage(failure)).toBe(
    "This badge is too large for an A4 page. Reduce its width and height in the badge template before reprinting.",
  );
});
