import type * as React from "react";
import { cn } from "@/lib/utils";

/** Rounded muted outer container. */
export function Frame({ className, ...props }: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      className={cn("relative flex flex-col rounded-2xl bg-muted/72 p-1", className)}
      data-slot="frame"
      {...props}
    />
  );
}
