import type { BadgeConfig } from "@/features/badges/badge-types";
import { cutGuidePath } from "@/features/badges/badge-cut-guides";
import type { Rect } from "@/features/badges/badge-layout";
import { mmToPt, sheetGrid, sheetSlotOriginMm } from "@/shared/badge-geometry";
import { chunk } from "@/lib/chunk";

/**
 * One sheet page with each item placed at its badge rectangle in PDF points and the sheet cut guide path.
 */
export type BadgeSheetPage<T> = {
  key: string;
  badges: { item: T; rect: Rect }[];
  cutGuidePath: string;
};

/**
 * Paginated badge sheet layout with page dimensions in PDF points and badges per sheet.
 */
export type BadgeSheet<T> = {
  widthPt: number;
  heightPt: number;
  perSheet: number;
  pages: BadgeSheetPage<T>[];
};

/**
 * Lays items out across badge sheet pages using the config paper size and badge dimensions in millimetres, keying each page with the comma-joined item keys from keyOf.
 */
export function badgeSheet<T>(
  config: Pick<BadgeConfig, "paperSize" | "badge">,
  items: T[],
  keyOf: (item: T) => string,
): BadgeSheet<T> {
  const grid = sheetGrid(config);
  const width = mmToPt(config.badge.widthMm);
  const height = mmToPt(config.badge.heightMm);

  const pages = chunk(items, grid.perSheet).map((pageItems) => {
    const badges = pageItems.map((item, slot) => {
      const origin = sheetSlotOriginMm(grid, config.badge, slot);

      return { item, rect: { x: mmToPt(origin.xMm), y: mmToPt(origin.yMm), width, height } };
    });

    return {
      key: pageItems.map(keyOf).join(","),
      badges,
      cutGuidePath: cutGuidePath(badges.map((badge) => badge.rect)),
    };
  });

  return {
    widthPt: mmToPt(grid.sheetWidthMm),
    heightPt: mmToPt(grid.sheetHeightMm),
    perSheet: grid.perSheet,
    pages,
  };
}
