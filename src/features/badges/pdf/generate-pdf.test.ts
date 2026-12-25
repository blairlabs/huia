import { expect, it } from "@effect/vitest";
import { Cause, Effect, Exit } from "effect";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";
import { generateBadgePdfBlob } from "@/features/badges/pdf/generate-pdf";

it.effect("badge sheet layout defects reject outside the PDF renderer boundary", () =>
  Effect.gen(function* () {
    const config = {
      ...DEFAULT_BADGE_CONFIG,
      paperSize: "a4" as const,
      badge: { widthMm: 500, heightMm: 500 },
      lines: [],
    };

    const exit = yield* Effect.exit(
      generateBadgePdfBlob({
        participants: [],
        branding: { logo: null, sponsorLogos: [] },
        config,
      }),
    );

    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toMatchObject({
      message: expect.stringContaining("does not fit on A4"),
    });
  }),
);
