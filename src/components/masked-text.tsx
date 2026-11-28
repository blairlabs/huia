"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const mask = "blur-[5px] hover:blur-none focus-within:blur-none active:blur-none";

export function MaskedText({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-block max-w-full align-bottom", mask, className)}>{children}</span>
  );
}

export function MaskedValue({ children, className }: { children: ReactNode; className?: string }) {
  const [revealed, setRevealed] = useState(false);

  return (
    <Button
      variant="link"
      size={null}
      aria-pressed={revealed}
      className={cn(
        "h-auto max-w-full justify-start outline-offset-2 hover:no-underline",
        revealed ? "" : mask,
        className,
      )}
      onClick={() => setRevealed((current) => !current)}
    >
      {children}
    </Button>
  );
}
