import { normalizeBadgeConfig } from "@/shared/badge-config";
import type { BadgeConfig } from "@/features/badges/badge-types";

/**
 * Normalizes a badge config for export with the same dimension rounding and colour lowercasing used when saving.
 */
export function normalizeBadgeExportConfig(config: BadgeConfig): BadgeConfig {
  return normalizeBadgeConfig(config);
}
