import type { ReactNode } from "react";
import { Fieldset, FieldsetLegend } from "@/components/ui/fieldset";
import { cn } from "@/lib/utils";

export function FormFieldset({
  legend,
  className,
  children,
}: {
  legend: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Fieldset className={cn("flex flex-col gap-3", className)}>
      <FieldsetLegend className="mb-1 text-sm">{legend}</FieldsetLegend>
      {children}
    </Fieldset>
  );
}
