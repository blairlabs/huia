import { Result } from "effect";
import { normalizeBadgeConfig } from "@/shared/badge-config";
import { shouldNeverHappen } from "@/shared/defects";
import type { BadgeConfig } from "@/features/badges/badge-types";

/**
 * Normalizes a badge config for export with the same dimension rounding and colour lowercasing used when saving.
 * The config must already pass the Badge Template schema, as drafts are checked and saved templates were validated on save.
 *
 * @throws {Error} A defect when a retained colour is invalid, because schema validation should have rejected it.
 */
export function normalizeBadgeExportConfig(config: BadgeConfig): BadgeConfig {
  return Result.getOrElse(normalizeBadgeConfig(config), (error) =>
    shouldNeverHappen(`Badge export config at ${error.path.join(".")} skipped schema validation`),
  );
}
