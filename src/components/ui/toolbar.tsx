"use client";

import { Toolbar as ToolbarPrimitive } from "@base-ui/react/toolbar";
import type React from "react";
import { cn } from "@/lib/utils";

/** Root toolbar container wrapping Base UI `ToolbarPrimitive.Root` with card surface and border styling. */
export function Toolbar({ className, ...props }: ToolbarPrimitive.Root.Props): React.ReactElement {
  return (
    <ToolbarPrimitive.Root
      className={cn(
        "relative flex gap-2 rounded-xl border bg-card not-dark:bg-clip-padding p-1 text-card-foreground",
        className,
      )}
      data-slot="toolbar"
      {...props}
    />
  );
}

/** Action button inside a `Toolbar`, forwarding props to `ToolbarPrimitive.Button`. */
export function ToolbarButton({
  className,
  ...props
}: ToolbarPrimitive.Button.Props): React.ReactElement {
  return (
    <ToolbarPrimitive.Button className={cn(className)} data-slot="toolbar-button" {...props} />
  );
}

/** Navigable link inside a `Toolbar`, forwarding props to `ToolbarPrimitive.Link`. */
export function ToolbarLink({
  className,
  ...props
}: ToolbarPrimitive.Link.Props): React.ReactElement {
  return <ToolbarPrimitive.Link className={cn(className)} data-slot="toolbar-link" {...props} />;
}

/** Input control inside a `Toolbar`, forwarding props to `ToolbarPrimitive.Input`. */
export function ToolbarInput({
  className,
  ...props
}: ToolbarPrimitive.Input.Props): React.ReactElement {
  return <ToolbarPrimitive.Input className={cn(className)} data-slot="toolbar-input" {...props} />;
}

/** Flex row grouping related controls within a `Toolbar`. */
export function ToolbarGroup({
  className,
  ...props
}: ToolbarPrimitive.Group.Props): React.ReactElement {
  return (
    <ToolbarPrimitive.Group
      className={cn("flex items-center gap-1", className)}
      data-slot="toolbar-group"
      {...props}
    />
  );
}

/** Orientation-aware hairline divider separating groups or controls within a `Toolbar`. */
export function ToolbarSeparator({
  className,
  ...props
}: ToolbarPrimitive.Separator.Props): React.ReactElement {
  return (
    <ToolbarPrimitive.Separator
      className={cn(
        "shrink-0 bg-border data-[orientation=horizontal]:my-0.5 data-[orientation=vertical]:my-1.5 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-px data-[orientation=vertical]:not-[[class^='h-']]:not-[[class*='_h-']]:self-stretch",
        className,
      )}
      data-slot="toolbar-separator"
      {...props}
    />
  );
}

export { ToolbarPrimitive };
