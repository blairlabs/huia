import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function LineSkeleton({ className }: { className?: string }) {
  return (
    <Skeleton aria-hidden className={cn("block h-[1lh] max-w-full rounded-sm w-full", className)} />
  );
}
