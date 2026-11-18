export const breadcrumbPillClassName =
  "w-fit max-w-full rounded-full bg-background/75 px-3 py-2 shadow-xs/5 ring-1 ring-border backdrop-blur-md";

export const washSurfaceClassName =
  "[--muted-foreground:color-mix(in_oklab,var(--foreground)_75%,var(--background))]";

export const coverHeights = {
  default: "h-56 sm:h-64",
  organisation: "h-56 sm:h-72",
  tall: "h-72 sm:h-80",
} as const;

export type CoverHeight = keyof typeof coverHeights;

export type PublicCover = CoverHeight | "wash";
