import { normalizeBadgeConfig } from "@/shared/badge-config";
import type { BadgeConfig } from "@/features/badges/badge-types";

export function normalizeBadgeExportConfig(config: BadgeConfig): BadgeConfig {
  return normalizeBadgeConfig(config);
}
