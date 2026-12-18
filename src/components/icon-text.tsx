import { cn } from "@/lib/utils";
import type { ComponentProps, ReactElement } from "react";

/** Flex container pairing a leading or trailing `icon` (`iconSide` defaults to `"start"`) with text content. */
export function IconText({
  icon,
  iconSide = "start",
  className,
  children,
  ...props
}: Omit<ComponentProps<"span">, "ref"> & { icon: ReactElement; iconSide?: "start" | "end" }) {
  const slot = (
    <span className="flex h-lh shrink-0 items-center [&_svg:not([class*='size-'])]:size-4">
      {icon}
    </span>
  );

  return (
    <span className={cn("flex items-start gap-2", className)} {...props}>
      {iconSide === "start" ? slot : null}
      <span className="min-w-0">{children}</span>
      {iconSide === "end" ? slot : null}
    </span>
  );
}
