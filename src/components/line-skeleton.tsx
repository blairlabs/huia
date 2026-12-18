import type { ComponentProps } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Decorative single-line skeleton placeholder (`h-[1lh]`, `aria-hidden`) sized to the surrounding text line height. */
export function LineSkeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <Skeleton
      className={cn("block h-[1lh] max-w-full rounded-sm w-full", className)}
      {...props}
      aria-hidden
    />
  );
}
