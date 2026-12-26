import { describe, expect, it } from "vite-plus/test";
import {
  badgesPdfFilename,
  batchBadgeConfig,
  testSheetParticipants,
} from "@/features/badges/badge-print-output";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";
import type { BadgeParticipant } from "@/features/badges/badge-types";
import { sheetGrid } from "@/shared/badge-geometry";
import { interpolate } from "@/shared/template-variables";

const CR80_ON_A4 = { paperSize: "a4" as const, badge: { widthMm: 86, heightMm: 54 } };

function participantsOf(count: number): BadgeParticipant[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    name: `Participant ${index}`,
    answersByKey: {},
  }));
}

describe("testSheetParticipants", () => {
  it("fills exactly one sheet when the Event has more Participants than fit", () => {
    const { perSheet } = sheetGrid(CR80_ON_A4);
    const sheet = testSheetParticipants(CR80_ON_A4, participantsOf(perSheet + 5));

    expect(sheet).toHaveLength(perSheet);
    expect(sheet[0]?.id).toBe("p0");
  });

  it("prints only the Participants there are when fewer than a sheet", () => {
    expect(testSheetParticipants(CR80_ON_A4, participantsOf(2))).toHaveLength(2);
  });

  it("fills one sheet with placeholder badges when the Event has no Participants", () => {
    const sheet = testSheetParticipants(CR80_ON_A4, []);

    expect(sheet).toHaveLength(sheetGrid(CR80_ON_A4).perSheet);
    expect(sheet.every((participant) => participant === undefined)).toBe(true);
  });
});

describe("batchBadgeConfig", () => {
  it("prints with the default Badge Template when none is saved, keeping its sheet size", () => {
    expect(batchBadgeConfig(null)).toMatchObject({
      paperSize: DEFAULT_BADGE_CONFIG.paperSize,
      badge: DEFAULT_BADGE_CONFIG.badge,
    });
  });

  it("prints only Participant values, never literal text, when no Badge Template is saved", () => {
    const literalText = batchBadgeConfig(null).lines.map((line) => interpolate(line.template, {}));

    expect(literalText.join("")).toBe("");
  });
});

describe("badgesPdfFilename", () => {
  it("names the PDF after the Event", () => {
    expect(badgesPdfFilename("Kiwi Camp 2026!")).toBe("kiwi-camp-2026-badges.pdf");
  });

  it("falls back when the Event name has no usable characters", () => {
    expect(badgesPdfFilename("!!!")).toBe("badges.pdf");
  });
});
