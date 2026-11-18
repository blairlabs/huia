import { describe, expect, it } from "vite-plus/test";
import { coverHeights, tallestCoverRem } from "@/components/public/public-cover-styles";

describe("coverHeights", () => {
  it.each(Object.entries(coverHeights))(
    "keeps the %s cover within the aurora's drawn band",
    (_, classes) => {
      const assignments = classes.match(/--cover-height:[^\]]+/g) ?? [];

      const spacings = assignments.map((assignment) =>
        Number(/^--cover-height:--spacing\(([\d.]+)\)$/.exec(assignment)?.[1]),
      );

      expect(assignments.length).toBeGreaterThan(0);
      expect(spacings.every(Number.isFinite)).toBe(true);
      expect(Math.max(...spacings) / 4).toBeLessThanOrEqual(tallestCoverRem);
    },
  );
});
