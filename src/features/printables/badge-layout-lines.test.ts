import { describe, expect, it } from "vitest";
import { computeBadgeLayout, type BadgeRegionItem } from "@/features/printables/badge-layout";
import { DEFAULT_BADGE_CONFIG, mmToPt } from "@/features/printables/printable-types";
import type {
  BadgeConfig,
  BadgeCountryFlagLine,
  BadgeLine,
  BadgeLinePosition,
  BadgeParticipant,
} from "@/features/printables/printable-types";

const PARTICIPANT: BadgeParticipant = {
  id: "reg1",
  name: "Aroha Ngata",
  email: "aroha@example.com",
  answersByKey: { country: "Switzerland" },
  flagCodesByKey: { country: "CH" },
};

function flagLine(overrides: Partial<BadgeCountryFlagLine> = {}): BadgeCountryFlagLine {
  return {
    kind: "countryFlag",
    id: "flag",
    fieldKey: "country",
    position: "middle",
    horizontalAlignment: "center",
    heightMm: 20,
    order: 0,
    ...overrides,
  };
}

function withLines(lines: BadgeLine[], config: Partial<BadgeConfig> = {}): BadgeConfig {
  return {
    ...DEFAULT_BADGE_CONFIG,
    ...config,
    lines: lines.map((line, order) => ({ ...line, order })),
  };
}

function layoutFor(config: BadgeConfig, participant: BadgeParticipant | null = PARTICIPANT) {
  return computeBadgeLayout({
    config,
    branding: { sponsorLogoUrls: [] },
    widthPt: mmToPt(config.badge.widthMm),
    heightPt: mmToPt(config.badge.heightMm),
    participant: participant ?? undefined,
  });
}

function describeItems(items: BadgeRegionItem[]) {
  return items.map((item) => (item.kind === "text" ? item.value : `flag:${item.code}`));
}

const [nameLine, emailLine, yearLine] = DEFAULT_BADGE_CONFIG.lines;

describe("country flag lines", () => {
  it.each([
    { label: "above", lines: [flagLine(), nameLine, emailLine] },
    { label: "between", lines: [nameLine, flagLine(), emailLine] },
    { label: "below", lines: [nameLine, emailLine, flagLine()] },
  ])("prints the flag $label the text lines in list order", ({ lines }) => {
    const middle = layoutFor(withLines(lines)).regions.middle;

    const expected = lines.map((line) =>
      line.kind === "countryFlag"
        ? "flag:CH"
        : line.template.includes("name")
          ? "Aroha Ngata"
          : "aroha@example.com",
    );

    expect(describeItems(middle.items)).toEqual(expected);
  });

  it.each<BadgeLinePosition>(["top", "middle", "bottom"])(
    "places a flag in the %s region",
    (position) => {
      const layout = layoutFor(withLines([nameLine, flagLine({ position })]));

      expect(describeItems(layout.regions[position].items)).toContain("flag:CH");
    },
  );

  it("aligns each flag on its own", () => {
    const layout = layoutFor(
      withLines([nameLine, flagLine({ id: "left", horizontalAlignment: "left" })]),
    );

    const flag = layout.regions.middle.items.find((item) => item.kind === "countryFlag");

    expect(flag?.alignSelf).toBe("flex-start");
  });

  it("keeps the configured height when the flag fits", () => {
    const flag = layoutFor(withLines([nameLine, flagLine()])).regions.middle.items.find(
      (item) => item.kind === "countryFlag",
    );

    expect(flag?.heightPt).toBeCloseTo(mmToPt(20));
  });

  it("shrinks flags that would overflow the printable alongside the text", () => {
    const config = withLines([flagLine({ heightMm: 50 }), nameLine, emailLine], {
      badge: { widthMm: 90, heightMm: 54, cornerRadiusMm: 0, contentPaddingMm: 8 },
    });

    const layout = layoutFor(config);
    const middle = layout.regions.middle;
    const flag = middle.items.find((item) => item.kind === "countryFlag");

    const stackHeight =
      middle.items.reduce((total, item) => total + item.heightPt, 0) +
      (middle.items.length - 1) * middle.gapPt;

    expect(flag?.heightPt).toBeLessThan(mmToPt(50));
    expect(stackHeight).toBeLessThanOrEqual((middle.height ?? 0) + 0.001);
  });

  it("leaves out the flag for a participant without a country", () => {
    const layout = layoutFor(withLines([nameLine, flagLine()]), {
      ...PARTICIPANT,
      flagCodesByKey: {},
    });

    expect(describeItems(layout.regions.middle.items)).toEqual(["Aroha Ngata"]);
  });

  it("shows a placeholder flag in the editor preview", () => {
    const layout = layoutFor(withLines([flagLine(), yearLine]), null);

    expect(describeItems(layout.regions.middle.items)).toEqual(["flag:null"]);
  });
});
