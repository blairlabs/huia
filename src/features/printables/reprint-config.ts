import {
  DEFAULT_BADGE_CONFIG,
  isBadgeSizeValid,
  type BadgeConfig,
} from "@/features/printables/printable-types";
import type { PaperSize, SheetOrientation } from "@/shared/badge-geometry";

const A4_ORIENTATIONS = [
  { paperSize: "a4", sheetOrientation: "portrait" },
  { paperSize: "a4", sheetOrientation: "landscape" },
] as const satisfies { paperSize: PaperSize; sheetOrientation: SheetOrientation }[];

export function reprintBadgeConfig(templateConfig?: BadgeConfig): BadgeConfig {
  const config = templateConfig ?? DEFAULT_BADGE_CONFIG;

  const orientation =
    A4_ORIENTATIONS.find((candidate) => isBadgeSizeValid({ ...config, ...candidate })) ??
    A4_ORIENTATIONS[0];

  return { ...config, ...orientation };
}
