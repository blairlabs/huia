import type { ReactNode } from "react";
import { Fieldset, FieldsetLegend } from "@/components/ui/fieldset";
import { cn } from "@/lib/utils";

/** Group of related form fields rendered inside a labelled `Fieldset`. */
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
    <Fieldset className="flex flex-col gap-3">
      <FieldsetLegend className="text-sm">{legend}</FieldsetLegend>
      <div className={cn("flex flex-col gap-4", className)}>{children}</div>
    </Fieldset>
  );
}
