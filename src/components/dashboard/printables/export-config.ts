import { normalizeBadgeConfig } from "@/shared/badge-config";
import type { BadgeConfig } from "./types";

export function normalizeBadgeExportConfig(config: BadgeConfig): BadgeConfig {
  return normalizeBadgeConfig(config);
}
