"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { CircleHelpIcon, TriangleAlertIcon } from "lucide-react";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const TONE = {
  info: {
    label: "More information",
    icon: CircleHelpIcon,
    trigger: "text-muted-foreground hover:bg-accent hover:text-foreground",
    popup: "max-w-72",
  },
  warning: {
    label: "Warning",
    icon: TriangleAlertIcon,
    trigger: "text-warning-foreground hover:bg-warning/8",
    popup: "max-w-72 border-warning/40 text-warning-foreground",
  },
} as const;

/** Interactive help or warning icon button that opens a tooltip; defaults to `tone = "info"` and suppresses click propagation so it can sit inside field labels. */
export function FieldHint({
  children,
  tone = "info",
  label,
}: {
  children: ReactNode;
  tone?: keyof typeof TONE;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const config = TONE[tone];
  const Icon = config.icon;
  const accessibleLabel = label ?? config.label;

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger
        type="button"
        aria-label={accessibleLabel}
        delay={0}
        closeOnClick={false}
        className={cn(
          "relative inline-flex size-5 shrink-0 items-center justify-center rounded-full outline-none",
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
          "pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:size-11 pointer-coarse:after:-translate-1/2",
          config.trigger,
        )}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
      >
        <Icon
          aria-hidden="true"
          className={cn("size-3.5", tone === "warning" && "-translate-y-[0.5px]")}
        />
      </TooltipTrigger>
      <TooltipPopup className={cn("text-left text-pretty", config.popup)}>{children}</TooltipPopup>
    </Tooltip>
  );
}
