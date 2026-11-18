import { describe, expect, it } from "vite-plus/test";
import { coverHeights, tallestCoverRem } from "@/components/public/public-cover-styles";

describe("coverHeights", () => {
  it.each(Object.entries(coverHeights))(
    "keeps the %s cover within the aurora's drawn band",
    (_, classes) => {
      const spacings = [...classes.matchAll(/--spacing\((\d+)\)/g)].map(([, units]) =>
        Number(units),
      );

      expect(spacings.length).toBeGreaterThan(0);
      expect(Math.max(...spacings) / 4).toBeLessThanOrEqual(tallestCoverRem);
    },
  );
});
