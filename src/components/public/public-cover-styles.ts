/** Tailwind class list for the translucent pill container around public breadcrumbs. */
export const breadcrumbPillClassName =
  "w-fit max-w-full rounded-full bg-background/75 px-3 py-2 shadow-xs/5 ring-1 ring-border backdrop-blur-md";

/** CSS custom property override increasing `--muted-foreground` contrast over the prism backdrop. */
export const prismSurfaceClassName =
  "[--muted-foreground:color-mix(in_oklab,var(--foreground)_75%,var(--background))]";

/** Responsive `--cover-height` CSS variable presets (`default`, `organisation`, `tall`) for public cover bands. */
export const coverHeights = {
  default: "[--cover-height:--spacing(56)] sm:[--cover-height:--spacing(64)]",
  organisation: "[--cover-height:--spacing(56)] sm:[--cover-height:--spacing(72)]",
  tall: "[--cover-height:--spacing(72)] sm:[--cover-height:--spacing(80)]",
} as const;

/** Maximum cover band height in `rem`, matching the tallest desktop preset (`tall`). */
export const tallestCoverRem = 20;

/** Named height preset key from `coverHeights`. */
export type CoverHeight = keyof typeof coverHeights;

/** Cover style variant for Public pages: a top band height preset or `"prism"` full-viewport backdrop. */
export type PublicCover = CoverHeight | "prism";
