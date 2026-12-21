import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

const bannerVariants = cva(
  "flex w-full items-center justify-center gap-2 border-b px-4 py-1.5 text-center text-sm [&>svg]:size-4 [&>svg]:shrink-0",
  {
    defaultVariants: {
      variant: "warning",
    },
    variants: {
      variant: {
        warning:
          "border-warning/32 bg-[color-mix(in_srgb,var(--color-warning)_8%,var(--color-background))] text-warning-foreground dark:bg-[color-mix(in_srgb,var(--color-warning)_16%,var(--color-background))]",
      },
    },
  },
);

/**
 * Renders a full-width strip for an app-wide notice, with an optional leading icon.
 *
 * The caller positions it and sets any live-region role. Tones are mixed into the background rather than
 * layered over it, so a banner overlaying the page stays opaque.
 */
export function Banner({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof bannerVariants>): React.ReactElement {
  return (
    <div className={cn(bannerVariants({ variant }), className)} data-slot="banner" {...props} />
  );
}
