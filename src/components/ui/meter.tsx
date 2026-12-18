"use client";

import { Meter as MeterPrimitive } from "@base-ui/react/meter";
import type React from "react";
import { cn } from "@/lib/utils";

/** Root meter display for a bounded measurement, rendering a default track and indicator when `children` is omitted. */
export function Meter({
  className,
  children,
  ...props
}: MeterPrimitive.Root.Props): React.ReactElement {
  return (
    <MeterPrimitive.Root className={cn("flex w-full flex-col gap-2", className)} {...props}>
      {children ? (
        children
      ) : (
        <MeterTrack>
          <MeterIndicator />
        </MeterTrack>
      )}
    </MeterPrimitive.Root>
  );
}

/** Accessible text label associated with the enclosing `Meter`. */
export function MeterLabel({
  className,
  ...props
}: MeterPrimitive.Label.Props): React.ReactElement {
  return (
    <MeterPrimitive.Label
      className={cn("font-medium text-foreground text-sm", className)}
      data-slot="meter-label"
      {...props}
    />
  );
}

/** Background track bar for `MeterIndicator`, supporting `"default"`, `"sm"`, and `"xs"` heights. */
export function MeterTrack({
  className,
  size = "default",
  ...props
}: MeterPrimitive.Track.Props & { size?: "default" | "sm" | "xs" }): React.ReactElement {
  return (
    <MeterPrimitive.Track
      className={cn(
        "block w-full overflow-hidden rounded-full bg-input",
        size === "default" && "h-2",
        size === "sm" && "h-1.5",
        size === "xs" && "h-1",
        className,
      )}
      data-slot="meter-track"
      {...props}
    />
  );
}

/** Filled progress bar inside `MeterTrack` reflecting the current `Meter` value. */
export function MeterIndicator({
  className,
  ...props
}: MeterPrimitive.Indicator.Props): React.ReactElement {
  return (
    <MeterPrimitive.Indicator
      className={cn(
        "rounded-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none",
        className,
      )}
      data-slot="meter-indicator"
      {...props}
    />
  );
}

/** Tabular numeric text readout displaying the current `Meter` value. */
export function MeterValue({
  className,
  ...props
}: MeterPrimitive.Value.Props): React.ReactElement {
  return (
    <MeterPrimitive.Value
      className={cn("text-foreground text-sm tabular-nums", className)}
      data-slot="meter-value"
      {...props}
    />
  );
}

export { MeterPrimitive };
