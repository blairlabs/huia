import { TextMorph } from "torph/react";

import { cn } from "@/lib/utils";

export function PendingLabel({
  pending,
  label,
  pendingLabel,
  className,
}: {
  pending: boolean;
  label: string;
  pendingLabel: string;
  className?: string;
}) {
  return (
    <span className={cn("inline-grid justify-items-center *:col-start-1 *:row-start-1", className)}>
      <span aria-hidden="true" className="invisible">
        {label}
      </span>
      <span aria-hidden="true" className="invisible">
        {pendingLabel}
      </span>
      <TextMorph duration={250} ease="cubic-bezier(0.23, 1, 0.32, 1)" respectReducedMotion>
        {pending ? pendingLabel : label}
      </TextMorph>
    </span>
  );
}
