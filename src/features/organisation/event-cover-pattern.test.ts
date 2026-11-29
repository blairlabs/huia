import { describe, expect, it } from "vite-plus/test";
import {
  EVENT_COVER_HEIGHT,
  EVENT_COVER_WIDTH,
  eventCoverPattern,
} from "@/features/organisation/event-cover-pattern";

const EVENT_IDS = Array.from({ length: 40 }, (_, index) => `event_${index}7xk2m9`);

describe("eventCoverPattern", () => {
  it("gives one event the same pattern every time", () => {
    const first = eventCoverPattern("jx7f2m9xq1", "#0e7490");

    expect(eventCoverPattern("jx7f2m9xq1", "#0e7490")).toEqual(first);
  });

  it("spreads events across every family", () => {
    const families = new Set(EVENT_IDS.map((id) => eventCoverPattern(id, "#0e7490").family));

    expect(families).toEqual(new Set(["arcs", "brick", "crosses", "waves"]));
  });

  it("tints the stroke with the organisation accent", () => {
    const teal = eventCoverPattern("jx7f2m9xq1", "#0e7490");
    const violet = eventCoverPattern("jx7f2m9xq1", "#7c3aed");

    expect(teal.stroke).toMatch(/^oklch\(0\.62 0\.0\d+ \d+\.\d\)$/u);
    expect(teal.stroke).not.toBe(violet.stroke);
  });

  it("falls back to a neutral stroke without an accent", () => {
    expect(eventCoverPattern("jx7f2m9xq1", null).stroke).toBe("oklch(0.62 0 0)");
  });

  it("keeps an achromatic accent neutral", () => {
    expect(eventCoverPattern("jx7f2m9xq1", "#000000").stroke).toMatch(/^oklch\(0\.62 0\.000 /u);
  });

  it("tiles the cover exactly, leaving no partial tile on any edge", () => {
    const tiles = EVENT_IDS.map((id) => eventCoverPattern(id, "#0e7490"));

    for (const { family, tileWidth, tileHeight } of tiles) {
      expect({ family, width: EVENT_COVER_WIDTH % tileWidth }).toEqual({ family, width: 0 });
      expect({ family, height: EVENT_COVER_HEIGHT % tileHeight }).toEqual({ family, height: 0 });
    }
  });

  it("keeps the stroke subtle in every case", () => {
    for (const id of EVENT_IDS) {
      const pattern = eventCoverPattern(id, "#0e7490");

      expect(pattern.strokeOpacity).toBeGreaterThanOrEqual(0.24);
      expect(pattern.strokeOpacity).toBeLessThanOrEqual(0.36);
    }
  });
});
