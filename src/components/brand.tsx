import { Link } from "@tanstack/react-router";
import { CalendarIcon } from "lucide-react";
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
        <CalendarIcon className="size-3.5" />
      </span>
      <span>Trestle</span>
    </Link>
  );
}
