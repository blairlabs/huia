import type { ReactNode } from "react";
import { Fieldset, FieldsetLegend } from "@/components/ui/fieldset";

/** Group of related form fields rendered inside a labelled `Fieldset`. */
export function FormFieldset({ legend, children }: { legend: ReactNode; children: ReactNode }) {
  return (
    <Fieldset className="flex flex-col gap-3">
      <FieldsetLegend className="text-sm">{legend}</FieldsetLegend>
      <div className="flex flex-col gap-4">{children}</div>
    </Fieldset>
  );
}
