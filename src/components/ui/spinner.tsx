import { LoaderCircleIcon } from "lucide-react";
import type React from "react";
import { cn } from "@/lib/utils";

/** Animated loading spinner icon with `role="status"` and a default `"Loading"` label. */
export function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof LoaderCircleIcon>): React.ReactElement {
  return (
    <LoaderCircleIcon
      aria-label="Loading"
      className={cn("motion-safe:animate-spin", className)}
      role="status"
      {...props}
    />
  );
}
