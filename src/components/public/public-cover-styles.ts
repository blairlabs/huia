export const breadcrumbPillClassName =
  "w-fit max-w-full rounded-full bg-background/75 px-3 py-2 shadow-xs/5 ring-1 ring-border backdrop-blur-md";

export const prismSurfaceClassName =
  "[--muted-foreground:color-mix(in_oklab,var(--foreground)_75%,var(--background))]";

export const coverHeights = {
  default: "[--cover-height:--spacing(56)] sm:[--cover-height:--spacing(64)]",
  organisation: "[--cover-height:--spacing(56)] sm:[--cover-height:--spacing(72)]",
  tall: "[--cover-height:--spacing(72)] sm:[--cover-height:--spacing(80)]",
} as const;

export const tallestCoverRem = 20;

export type CoverHeight = keyof typeof coverHeights;

export type PublicCover = CoverHeight | "prism";
