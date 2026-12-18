import type { Oklch } from "@/lib/color";

/** Light-mode page background surface colour used to preview accent contrast. */
export const THEME_LIGHT_BACKGROUND: Oklch = { l: 1, c: 0, h: 0 };

/** Dark-mode page background surface colour used to derive dark-mode accent contrast. */
export const THEME_DARK_BACKGROUND: Oklch = { l: 0.201, c: 0, h: 0 };

/** Dark-mode card surface colour used to derive and preview dark-mode accents. */
export const THEME_DARK_CARD: Oklch = { l: 0.222, c: 0, h: 0 };
