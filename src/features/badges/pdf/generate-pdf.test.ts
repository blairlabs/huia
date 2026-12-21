import { Effect } from "effect";
import { expect, test } from "vite-plus/test";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";
import { generateBadgePdfBlob } from "@/features/badges/pdf/generate-pdf";

test("badge sheet layout defects reject outside the PDF renderer boundary", async () => {
  const config = {
    ...DEFAULT_BADGE_CONFIG,
    paperSize: "a4" as const,
    badge: { widthMm: 500, heightMm: 500 },
    lines: [],
  };

  await expect(
    Effect.runPromise(
      generateBadgePdfBlob({
        participants: [],
        branding: { logo: null, sponsorLogos: [] },
        config,
      }),
    ),
  ).rejects.toThrow("does not fit on A4");
});
