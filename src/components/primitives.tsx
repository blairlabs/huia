import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

const gapMap = {
  0: "gap-0",
  1: "gap-1",
  2: "gap-2",
  3: "gap-3",
  4: "gap-4",
  6: "gap-6",
  8: "gap-8",
} as const;

type Gap = keyof typeof gapMap;

/** Vertical flex container with consistent spacing. */
export function Stack({ gap = 4, className, ...props }: ComponentProps<"div"> & { gap?: Gap }) {
  return <div className={cn("flex flex-col", gapMap[gap], className)} {...props} />;
}

/** Horizontal flex container, vertically centred, with consistent spacing. */
export function Row({ gap = 2, className, ...props }: ComponentProps<"div"> & { gap?: Gap }) {
  return <div className={cn("flex flex-row items-center", gapMap[gap], className)} {...props} />;
}

export function PageTitle({ className, ...props }: ComponentProps<"h1">) {
  return <h1 className={cn("text-2xl font-semibold tracking-tight", className)} {...props} />;
}

export function SectionTitle({ className, ...props }: ComponentProps<"h2">) {
  return <h2 className={cn("text-lg font-semibold tracking-tight", className)} {...props} />;
}

export function Muted({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

/** Centred page-level loading / empty state. */
export function CenteredMessage({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex min-h-[40vh] flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
