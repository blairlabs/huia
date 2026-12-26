import { useId } from "react";
import type { JSONContent } from "@tiptap/react";
import { useDebouncedSave } from "@/components/settings/auto-save-hooks";
import type { FieldSaveOptions } from "@/components/settings/auto-save-hooks";
import { InlineFieldError } from "@/components/forms/field-errors";
import { RichTextEditor } from "@/components/rich-text/rich-text-editor";

/** Rich text editor bound to the auto-save context that compares serialized content and saves debounced changes with inline error display. */
export function AutoSaveRichText({
  value,
  onSave,
  errorLabel,
  validate,
  disabled,
  "aria-labelledby": ariaLabelledBy,
}: FieldSaveOptions<JSONContent | undefined> & {
  value: JSONContent | undefined;
  disabled?: boolean;
  "aria-labelledby"?: string;
}) {
  const errorId = useId();

  const { draft, error, change } = useDebouncedSave(value, {
    onSave,
    errorLabel,
    validate,
    equals: (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null),
  });

  return (
    <div className="flex w-full flex-col gap-1.5">
      <RichTextEditor
        value={draft}
        onChange={change}
        disabled={disabled}
        invalid={Boolean(error)}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={error ? errorId : undefined}
      />
      <InlineFieldError id={errorId} message={error} />
    </div>
  );
}
