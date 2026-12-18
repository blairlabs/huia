"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import type React from "react";
import { cn } from "@/lib/utils";

/** Styled `<label>` component using Base UI `useRender`, supporting `"default"` and muted `"secondary"` variants. */
export function Label({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"label"> & { variant?: "default" | "secondary" }): React.ReactElement {
  const defaultProps = {
    className: cn(
      "inline-flex items-center gap-2 font-medium",
      variant === "secondary"
        ? "text-xs/4 text-muted-foreground"
        : "text-base/4.5 text-foreground sm:text-sm/4",
      className,
    ),
    "data-slot": "label",
  };

  return useRender({
    defaultTagName: "label",
    props: mergeProps<"label">(defaultProps, props),
    render,
  });
}
