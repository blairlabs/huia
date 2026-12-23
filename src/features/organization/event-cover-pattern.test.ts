import { describe, expect, it } from "vite-plus/test";
import {
  EVENT_COVER_HEIGHT,
  EVENT_COVER_WIDTH,
  eventCoverPattern,
} from "@/features/organization/event-cover-pattern";
import type { EventCoverFamily } from "@/features/organization/event-cover-pattern";
import { itemAt } from "@/shared/item-at-test-helper";

const EVENT_IDS = Array.from({ length: 40 }, (_, index) => `event_${index}7xk2m9`);

const SHIPPED_MOTIFS = {
  arcs: {
    path: "M28 0A28 28 0 0 1 0 28M28 0A28 28 0 0 0 56 28M0 28A28 28 0 0 1 28 56M56 28A28 28 0 0 0 28 56",
    width: 56,
    height: 56,
  },
  crosses: {
    path: "M20 10V30M10 20H30M0 0V8M0 0H8M40 0V8M40 0H32M0 40V32M0 40H8M40 40V32M40 40H32",
    width: 40,
    height: 40,
  },
  brick: {
    path: "M5 2H75A3 3 0 0 1 78 5V15A3 3 0 0 1 75 18H5A3 3 0 0 1 2 15V5A3 3 0 0 1 5 2ZM5 22H35A3 3 0 0 1 38 25V35A3 3 0 0 1 35 38H5A3 3 0 0 1 2 35V25A3 3 0 0 1 5 22ZM45 22H75A3 3 0 0 1 78 25V35A3 3 0 0 1 75 38H45A3 3 0 0 1 42 35V25A3 3 0 0 1 45 22Z",
    width: 80,
    height: 40,
  },
  waves: { path: "M0 12C10 4 30 20 40 12M0 28C10 20 30 36 40 28", width: 40, height: 40 },
} satisfies Record<EventCoverFamily, { path: string; width: number; height: number }>;

const PATTERNS = EVENT_IDS.map((id) => eventCoverPattern(id, "#0e7490"));

function byFamily<T>(read: (pattern: (typeof PATTERNS)[number]) => T) {
  return Object.fromEntries(PATTERNS.map((pattern) => [pattern.family, read(pattern)]));
}

function wrap(value: number, period: number) {
  const remainder = value % period;

  return remainder < 0 ? remainder + period : remainder;
}

function motifCoordinate(position: number, offset: number, tile: number, scale: number) {
  return wrap(position - offset, tile) / scale;
}

function arcMidpoint(
  [startX, startY]: [number, number],
  [endX, endY]: [number, number],
  radius: number,
  centreLeftOfChord: boolean,
): [number, number] {
  const halfX = (startX - endX) / 2;
  const halfY = (startY - endY) / 2;

  const reach =
    Math.sqrt(radius ** 2 / (halfX ** 2 + halfY ** 2) - 1) * (centreLeftOfChord ? 1 : -1);

  const chordX = (startX + endX) / 2;
  const chordY = (startY + endY) / 2;
  const centreX = chordX + reach * halfY;
  const centreY = chordY - reach * halfX;
  const length = Math.hypot(chordX - centreX, chordY - centreY);

  return [
    centreX + ((chordX - centreX) / length) * radius,
    centreY + ((chordY - centreY) / length) * radius,
  ];
}

const PATH_ARITY = new Map([
  ["M", 2],
  ["H", 1],
  ["V", 1],
  ["C", 6],
  ["A", 7],
]);

function pathPoints(path: string) {
  const points: [number, number][] = [];
  let current: [number, number] = [0, 0];

  for (const match of path.matchAll(/([MHVCAZ])([^MHVCAZ]*)/gu)) {
    const command = itemAt(match, 1);
    const args = itemAt(match, 2);

    const values = args
      .trim()
      .split(/[\s,]+/u)
      .filter(Boolean)
      .map(Number);

    const arity = PATH_ARITY.get(command) ?? 0;

    if (arity === 0) continue;

    for (let index = 0; index < values.length; index += arity) {
      const group = values.slice(index, index + arity);

      if (command === "H") current = [itemAt(group, 0), current[1]];
      else if (command === "V") current = [current[0], itemAt(group, 0)];
      else if (command === "C") {
        points.push([itemAt(group, 0), itemAt(group, 1)], [itemAt(group, 2), itemAt(group, 3)]);
        current = [itemAt(group, 4), itemAt(group, 5)];
      } else if (command === "A") {
        const end: [number, number] = [itemAt(group, 5), itemAt(group, 6)];

        points.push(
          arcMidpoint(current, end, itemAt(group, 0), itemAt(group, 3) !== itemAt(group, 4)),
        );
        current = end;
      } else current = [itemAt(group, 0), itemAt(group, 1)];

      points.push(current);
    }
  }

  return points;
}

describe("eventCoverPattern", () => {
  it("gives one event the same pattern every time", () => {
    const first = eventCoverPattern("jx7f2m9xq1", "#0e7490");

    expect(eventCoverPattern("jx7f2m9xq1", "#0e7490")).toEqual(first);
  });

  it("spreads events across every family", () => {
    expect(new Set(PATTERNS.map((pattern) => pattern.family))).toEqual(
      new Set(["arcs", "brick", "crosses", "waves"]),
    );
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

  it("draws the shipped motif for every family", () => {
    expect(byFamily((pattern) => pattern.path)).toEqual(
      Object.fromEntries(
        Object.entries(SHIPPED_MOTIFS).map(([family, motif]) => [family, motif.path]),
      ),
    );
  });

  it("stretches each motif to meet its tile edges so neighbours join", () => {
    for (const pattern of PATTERNS) {
      const motif = SHIPPED_MOTIFS[pattern.family];

      expect(motif.width * pattern.scaleX).toBeCloseTo(pattern.tileWidth, 9);
      expect(motif.height * pattern.scaleY).toBeCloseTo(pattern.tileHeight, 9);
    }
  });

  it("keeps the arcs as true circles", () => {
    expect(byFamily((pattern) => pattern.scaleX === pattern.scaleY).arcs).toBe(true);
  });

  it("repeats each family the chosen number of times across and down", () => {
    expect(
      byFamily((pattern) => [
        EVENT_COVER_WIDTH / pattern.tileWidth,
        EVENT_COVER_HEIGHT / pattern.tileHeight,
      ]),
    ).toEqual({ arcs: [5, 2.8125], crosses: [8, 5], brick: [4, 5], waves: [8, 5] });
  });

  it("centres each cover on a symmetry centre of its motif", () => {
    expect(
      byFamily((pattern) => [
        motifCoordinate(EVENT_COVER_WIDTH / 2, pattern.offsetX, pattern.tileWidth, pattern.scaleX),
        motifCoordinate(
          EVENT_COVER_HEIGHT / 2,
          pattern.offsetY,
          pattern.tileHeight,
          pattern.scaleY,
        ),
      ]),
    ).toEqual({ arcs: [28, 28], crosses: [20, 0], brick: [40, 30], waves: [20, 0] });
  });

  it("cuts the motif by the same amount at opposite edges", () => {
    for (const pattern of PATTERNS) {
      const { path, width, height } = SHIPPED_MOTIFS[pattern.family];

      const centreX = motifCoordinate(
        EVENT_COVER_WIDTH / 2,
        pattern.offsetX,
        pattern.tileWidth,
        pattern.scaleX,
      );

      const centreY = motifCoordinate(
        EVENT_COVER_HEIGHT / 2,
        pattern.offsetY,
        pattern.tileHeight,
        pattern.scaleY,
      );

      const key = ([x, y]: [number, number]) =>
        `${wrap(Math.round(x * 1000), width * 1000)},${wrap(Math.round(y * 1000), height * 1000)}`;

      const points = pathPoints(path);
      const rotated = points.map(([x, y]): [number, number] => [2 * centreX - x, 2 * centreY - y]);

      expect({ family: pattern.family, points: new Set(rotated.map(key)) }).toEqual({
        family: pattern.family,
        points: new Set(points.map(key)),
      });
    }
  });

  it("phases every family by whole user units", () => {
    for (const pattern of PATTERNS) {
      expect(Number.isInteger(pattern.offsetX)).toBe(true);
      expect(Number.isInteger(pattern.offsetY)).toBe(true);
    }
  });

  it("keeps the stroke subtle in every case", () => {
    for (const pattern of PATTERNS) {
      expect(pattern.strokeOpacity).toBeGreaterThanOrEqual(0.24);
      expect(pattern.strokeOpacity).toBeLessThanOrEqual(0.36);
    }
  });
});
