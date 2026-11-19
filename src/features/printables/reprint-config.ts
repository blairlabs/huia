import { ConvexError } from "convex/values";
import {
  DEFAULT_BADGE_CONFIG,
  isBadgeSizeValid,
  type BadgeConfig,
} from "@/features/printables/printable-types";

export function reprintBadgeConfig(templateConfig?: BadgeConfig): BadgeConfig {
  const config: BadgeConfig = { ...(templateConfig ?? DEFAULT_BADGE_CONFIG), paperSize: "a4" };

  if (!isBadgeSizeValid(config)) {
    throw new ConvexError(
      "This badge is too large for an A4 page. Reduce its width and height in the badge template before reprinting.",
    );
  }

  return config;
}
