import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

/** The product wordmark, used in the sidebar header and marketing pages. */
export function Brand({
  className,
  to = "/",
  ...props
}: Omit<ComponentProps<typeof Link>, "to"> & { to?: string }) {
  return (
    <Link
      to={to}
      className={cn("flex items-center gap-2 font-semibold tracking-tight", className)}
      {...props}
    >
      <span
        aria-hidden
        className="flex size-6 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground"
      >
        E
      </span>
      <span>Eventful</span>
    </Link>
  );
}
