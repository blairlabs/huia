import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function MaskedText({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-block max-w-full align-bottom blur-[5px] hover:blur-none focus-within:blur-none active:blur-none",
        className,
      )}
    >
      {children}
    </span>
  );
}
