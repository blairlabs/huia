import { describe, expect, it } from "vite-plus/test";
import {
  EVENT_COVER_HEIGHT,
  EVENT_COVER_WIDTH,
  eventCoverPattern,
  type EventCoverFamily,
} from "@/features/organisation/event-cover-pattern";

const EVENT_IDS = Array.from({ length: 40 }, (_, index) => `event_${index}7xk2m9`);

const SHIPPED_GEOMETRY = {
  arcs: {
    path: "M28 0A28 28 0 0 1 0 28M28 0A28 28 0 0 0 56 28M0 28A28 28 0 0 1 28 56M56 28A28 28 0 0 0 28 56",
    tileWidth: 56,
    tileHeight: 56,
  },
  crosses: {
    path: "M20 10V30M10 20H30M0 0V8M0 0H8M40 0V8M40 0H32M0 40V32M0 40H8M40 40V32M40 40H32",
    tileWidth: 40,
    tileHeight: 40,
  },
  brick: {
    path: "M5 2H75A3 3 0 0 1 78 5V15A3 3 0 0 1 75 18H5A3 3 0 0 1 2 15V5A3 3 0 0 1 5 2ZM5 22H35A3 3 0 0 1 38 25V35A3 3 0 0 1 35 38H5A3 3 0 0 1 2 35V25A3 3 0 0 1 5 22ZM45 22H75A3 3 0 0 1 78 25V35A3 3 0 0 1 75 38H45A3 3 0 0 1 42 35V25A3 3 0 0 1 45 22Z",
    tileWidth: 80,
    tileHeight: 40,
  },
  waves: {
    path: "M0 12C10 4 30 20 40 12M0 28C10 20 30 36 40 28",
    tileWidth: 40,
    tileHeight: 40,
  },
} satisfies Record<EventCoverFamily, { path: string; tileWidth: number; tileHeight: number }>;

function edgePartials(offset: number, tile: number, extent: number) {
  const lead = offset % tile;

  return { lead, trail: (extent - lead) % tile };
}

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

  it("draws the shipped motif and tile for every family", () => {
    const geometry = new Map<
      EventCoverFamily,
      { path: string; tileWidth: number; tileHeight: number }
    >();

    for (const id of EVENT_IDS) {
      const { family, path, tileWidth, tileHeight } = eventCoverPattern(id, "#0e7490");

      geometry.set(family, { path, tileWidth, tileHeight });
    }

    expect(Object.fromEntries(geometry)).toEqual(SHIPPED_GEOMETRY);
  });

  it("leaves the same partial tile at opposite edges", () => {
    for (const id of EVENT_IDS) {
      const { family, tileWidth, tileHeight, offsetX, offsetY } = eventCoverPattern(id, "#0e7490");

      expect({ family, x: edgePartials(offsetX, tileWidth, EVENT_COVER_WIDTH) }).toEqual({
        family,
        x: { lead: offsetX, trail: offsetX },
      });
      expect({ family, y: edgePartials(offsetY, tileHeight, EVENT_COVER_HEIGHT) }).toEqual({
        family,
        y: { lead: offsetY, trail: offsetY },
      });
    }
  });

  it("never ends flush on any edge", () => {
    for (const id of EVENT_IDS) {
      const { tileWidth, tileHeight, offsetX, offsetY } = eventCoverPattern(id, "#0e7490");

      const partials = [
        ...Object.values(edgePartials(offsetX, tileWidth, EVENT_COVER_WIDTH)),
        ...Object.values(edgePartials(offsetY, tileHeight, EVENT_COVER_HEIGHT)),
      ];

      for (const partial of partials) expect(partial).toBeGreaterThan(0);
    }
  });

  it("keeps the shipped motif count across and down the cover", () => {
    const counts = new Map<EventCoverFamily, string>();

    for (const id of EVENT_IDS) {
      const { family, tileWidth, tileHeight } = eventCoverPattern(id, "#0e7490");

      counts.set(
        family,
        `${Math.floor(EVENT_COVER_WIDTH / tileWidth)}x${Math.floor(EVENT_COVER_HEIGHT / tileHeight)}`,
      );
    }

    expect(Object.fromEntries(counts)).toEqual({
      arcs: "5x3",
      crosses: "8x4",
      brick: "4x4",
      waves: "8x4",
    });
  });

  it("keeps the stroke subtle in every case", () => {
    for (const id of EVENT_IDS) {
      const pattern = eventCoverPattern(id, "#0e7490");

      expect(pattern.strokeOpacity).toBeGreaterThanOrEqual(0.24);
      expect(pattern.strokeOpacity).toBeLessThanOrEqual(0.36);
    }
  });
});
