import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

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
        className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground"
      >
        <HugeiconsIcon icon={Calendar03Icon} size={14} />
      </span>
      <span>Lectern</span>
    </Link>
  );
}
