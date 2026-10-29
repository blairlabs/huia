import { normalizeBadgeConfig } from "@/shared/badge-config";
import type { BadgeConfig } from "@/features/printables/printable-types";

export function normalizeBadgeExportConfig(config: BadgeConfig): BadgeConfig {
  return normalizeBadgeConfig(config);
}
