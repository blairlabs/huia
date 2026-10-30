import { describe, expect, it } from "vitest";
import { computeBadgeLayout } from "@/features/printables/badge-layout";
import { DEFAULT_BADGE_CONFIG, mmToPt } from "@/features/printables/printable-types";
import type { BadgeConfig, BadgeParticipant } from "@/features/printables/printable-types";

const PARTICIPANT: BadgeParticipant = {
  id: "reg1",
  name: "Aroha Ngata",
  email: "aroha@example.com",
  answersByKey: { country: "Switzerland" },
  flagCodesByKey: { country: "CH" },
};

function layoutFor(config: BadgeConfig) {
  return computeBadgeLayout({
    config,
    branding: { sponsorLogoUrls: [] },
    widthPt: mmToPt(config.badge.widthMm),
    heightPt: mmToPt(config.badge.heightMm),
    participant: PARTICIPANT,
  });
}

describe("flag layout", () => {
  it("shrinks a flag that is taller than the space left beside the middle lines", () => {
    const config: BadgeConfig = {
      ...DEFAULT_BADGE_CONFIG,
      badge: { widthMm: 90, heightMm: 54, cornerRadiusMm: 0, contentPaddingMm: 8 },
      flagFieldKey: "country",
      flagHeightMm: 50,
    };

    const layout = layoutFor(config);
    const regionHeightPt = mmToPt(54) - layout.topInset - layout.padding;

    expect(layout.flag?.heightPt).toBeLessThan(mmToPt(50));
    expect((layout.flag?.heightPt ?? 0) + (layout.flag?.gapPt ?? 0)).toBeLessThan(regionHeightPt);
  });

  it("keeps the configured height when the flag fits", () => {
    const config: BadgeConfig = {
      ...DEFAULT_BADGE_CONFIG,
      flagFieldKey: "country",
      flagHeightMm: 20,
    };

    expect(layoutFor(config).flag?.heightPt).toBeCloseTo(mmToPt(20));
  });

  it("leaves out the flag for a participant without a country", () => {
    const config: BadgeConfig = { ...DEFAULT_BADGE_CONFIG, flagFieldKey: "country" };

    const layout = computeBadgeLayout({
      config,
      branding: { sponsorLogoUrls: [] },
      widthPt: mmToPt(110),
      heightPt: mmToPt(150),
      participant: { ...PARTICIPANT, flagCodesByKey: {} },
    });

    expect(layout.flag).toBeNull();
  });
});
