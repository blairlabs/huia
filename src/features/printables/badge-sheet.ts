import type { BadgeConfig } from "@/features/printables/printable-types";
import { cutGuidePath } from "@/features/printables/badge-cut-guides";
import type { Rect } from "@/features/printables/badge-layout";
import { mmToPt, sheetGrid, sheetSlotOriginMm } from "@/shared/badge-geometry";
import { chunk } from "@/lib/chunk";

export type BadgeSheetPage<T> = {
  key: string;
  badges: { item: T; rect: Rect }[];
  cutGuidePath: string;
};

export type BadgeSheet<T> = {
  widthPt: number;
  heightPt: number;
  perSheet: number;
  pages: BadgeSheetPage<T>[];
};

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
