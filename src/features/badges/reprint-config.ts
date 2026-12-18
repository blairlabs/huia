import { ConvexError } from "convex/values";
import {
  DEFAULT_BADGE_CONFIG,
  isBadgeSizeValid,
  type BadgeConfig,
} from "@/features/badges/badge-types";

/**
 * Resolve the config used to reprint a single badge: defaults to
 * `DEFAULT_BADGE_CONFIG`, forces A4 paper, and fails with a `ConvexError` when the
 * badge size does not fit an A4 page.
 */
export function reprintBadgeConfig(templateConfig?: BadgeConfig): BadgeConfig {
  const config: BadgeConfig = { ...(templateConfig ?? DEFAULT_BADGE_CONFIG), paperSize: "a4" };

  if (!isBadgeSizeValid(config)) {
    throw new ConvexError(
      "This badge is too large for an A4 page. Reduce its width and height in the badge template before reprinting.",
    );
  }

  return config;
}
