import { cn } from "@/lib/utils";

/** Circular success checkmark badge, with optional entry animation when `animate` is true (defaults to `false`). */
export function CheckBadge({
  className,
  animate = false,
}: {
  className?: string;
  animate?: boolean;
}) {
  return (
    <span
      data-animate={animate || undefined}
      className={cn(
        "check-badge flex items-center justify-center rounded-full bg-success-solid text-success-solid-foreground",
        className,
      )}
    >
      <svg viewBox="0 0 24 24" className="size-1/2" fill="none" aria-hidden>
        <path
          d="M6 12.5l4 4 8-9"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
