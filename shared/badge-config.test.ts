import * as Result from "effect/Result";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { BadgeConfigColorError, normalizeBadgeConfig } from "@/shared/badge-config";
import type { BadgeConfig, BadgeLine } from "@/shared/badge-config";
import { InvalidHexColorError } from "@/shared/color";

function line(id: string, overrides: Partial<BadgeLine> = {}): BadgeLine {
  return {
    id,
    template: `{{ ${id} }}`,
    position: "middle",
    fontFamily: "Geist",
    fontSizePt: 20,
    fontWeight: 400,
    textColor: "#000000",
    order: 0,
    ...overrides,
  };
}

function config(overrides: Partial<BadgeConfig> = {}): BadgeConfig {
  return {
    paperSize: "a4",
    badge: { widthMm: 86, heightMm: 54 },
    orgLogoHeightMm: 12,
    sponsorLogoHeightMm: 12,
    showLogo: true,
    showSponsorLogos: false,
    accentEnabled: true,
    accentColorSource: "organization",
    lineGapMm: 1.5,
    lines: [line("name")],
    ...overrides,
  };
}

function failureOf<A, E>(result: Result.Result<A, E>): E | null {
  return Result.isFailure(result) ? result.failure : null;
}

describe("normalizeBadgeConfig colours", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lowercases retained line colours and an enabled custom accent override", () => {
    const normalized = normalizeBadgeConfig(
      config({
        accentColorSource: "custom",
        accentColorOverride: "#AABBCC",
        lines: [line("name", { textColor: "#ABCDEF" })],
      }),
    );

    expect(Result.isSuccess(normalized) ? normalized.success : null).toMatchObject({
      accentColorOverride: "#aabbcc",
      lines: [{ id: "name", textColor: "#abcdef" }],
    });
  });

  it("returns BadgeConfigColorError at the invalid retained line's input path", () => {
    const failure = failureOf(
      normalizeBadgeConfig(
        config({ lines: [line("name"), line("email", { textColor: "#abc", order: -1 })] }),
      ),
    );

    expect(failure).toBeInstanceOf(BadgeConfigColorError);
    expect(failure).toMatchObject({
      operation: "normalizeBadgeConfig",
      reason: "InvalidHexColor",
      path: ["lines", 1, "textColor"],
      message: "Line text colour must be a #rrggbb hex value.",
    });
    expect(failure?.cause).toBeInstanceOf(InvalidHexColorError);
  });

  it("returns BadgeConfigColorError for an invalid enabled custom accent before checking lines", () => {
    const failure = failureOf(
      normalizeBadgeConfig(
        config({
          accentColorSource: "custom",
          accentColorOverride: "teal",
          lines: [line("name", { textColor: "red" })],
        }),
      ),
    );

    expect(failure).toMatchObject({
      path: ["accentColorOverride"],
      message: "Custom accent colour must be a #rrggbb hex value.",
    });
  });

  it("ignores invalid colours on dropped blank lines and on unused accent overrides", () => {
    const normalized = normalizeBadgeConfig(
      config({
        accentColorSource: "organization",
        accentColorOverride: "teal",
        lines: [line("name"), line("blank", { template: "  ", textColor: "red" })],
      }),
    );

    expect(Result.isSuccess(normalized) ? normalized.success : null).toMatchObject({
      accentColorOverride: undefined,
      lines: [{ id: "name" }],
    });
  });

  it("stops at the first invalid colour without generating IDs for later lines", () => {
    const randomUUID = vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      throw new TypeError("crypto.randomUUID is unavailable");
    });

    const lineFailure = failureOf(
      normalizeBadgeConfig(config({ lines: [line("name", { textColor: "red" }), line(" ")] })),
    );

    const accentFailure = failureOf(
      normalizeBadgeConfig(
        config({ accentColorSource: "custom", accentColorOverride: "teal", lines: [line(" ")] }),
      ),
    );

    expect(lineFailure).toMatchObject({ path: ["lines", 0, "textColor"] });
    expect(accentFailure).toMatchObject({ path: ["accentColorOverride"] });
    expect(randomUUID).not.toHaveBeenCalled();
  });
});
