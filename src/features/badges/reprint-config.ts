import { Data, Result } from "effect";
import { DEFAULT_BADGE_CONFIG, isBadgeSizeValid } from "@/features/badges/badge-types";
import type { BadgeConfig } from "@/features/badges/badge-types";
import { casesHandled } from "@/shared/defects";

/** Expected failure when a badge cannot fit on an A4 page for reprinting. */
export class BadgeReprintConfigError extends Data.TaggedError("BadgeReprintConfigError")<{
  readonly operation: "reprintBadgeConfig";
  readonly reason: "TooLargeForA4";
  readonly message: string;
}> {}

/** Translates a refused badge reprint into the message shown to the Admin or Helper printing it. */
export function badgeReprintFailureMessage(error: BadgeReprintConfigError): string {
  switch (error.reason) {
    case "TooLargeForA4":
      return "This badge is too large for an A4 page. Reduce its width and height in the badge template before reprinting.";
    default:
      return casesHandled(error.reason, "Unknown badge reprint failure reason");
  }
}

/**
 * Resolve the config used to reprint a single badge: defaults to
 * `DEFAULT_BADGE_CONFIG`, forces A4 paper, and fails when the
 * badge size does not fit an A4 page.
 *
 * @returns The A4 reprint config, or a `BadgeReprintConfigError` when the badge size cannot fit A4.
 */
export function reprintBadgeConfig(
  templateConfig?: BadgeConfig,
): Result.Result<BadgeConfig, BadgeReprintConfigError> {
  const config: BadgeConfig = { ...(templateConfig ?? DEFAULT_BADGE_CONFIG), paperSize: "a4" };

  if (!isBadgeSizeValid(config)) {
    return Result.fail(
      new BadgeReprintConfigError({
        operation: "reprintBadgeConfig",
        reason: "TooLargeForA4",
        message: `Badge does not fit an A4 page at ${config.badge.widthMm} × ${config.badge.heightMm} mm`,
      }),
    );
  }

  return Result.succeed(config);
}
