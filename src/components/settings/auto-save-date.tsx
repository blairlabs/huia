import { useId } from "react";
import { useCommitOnBlur } from "@/components/settings/auto-save-hooks";
import type { FieldSaveOptions } from "@/components/settings/auto-save-hooks";
import { InlineFieldError } from "@/components/forms/field-errors";
import { DatePicker } from "@/components/date-picker";

/** Date picker bound to the auto-save context that validates and commits immediately on selection with inline error display. */
export function AutoSaveDate({
  id,
  value,
  onSave,
  errorLabel,
  validate,
  min,
}: FieldSaveOptions<string> & { id?: string; value: string; min?: string }) {
  const errorId = useId();

  const { draft, error, change, commit } = useCommitOnBlur(value, {
    onSave,
    errorLabel,
    validate,
  });

  return (
    <div className="flex w-full flex-col gap-1.5">
      <DatePicker
        id={id}
        size="sm"
        value={draft}
        min={min}
        invalid={Boolean(error)}
        onValueChange={(next) => {
          change(next);
          void commit(next);
        }}
      />
      <InlineFieldError id={errorId} message={error} />
    </div>
  );
}
