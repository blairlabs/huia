import { normalizeBadgeConfig } from "@/convex/lib/badge_config";
import type { BadgeConfig } from "./types";

export function normalizeBadgeExportConfig(config: BadgeConfig): BadgeConfig {
  return normalizeBadgeConfig(config);
}
