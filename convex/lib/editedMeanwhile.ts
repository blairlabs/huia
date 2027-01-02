import { compareValues, ConvexError } from "convex/values";
import type { Value } from "convex/values";

type EditedValues = Readonly<Record<string, Value | undefined>>;

/** Tells someone whose dialog is out of date how to see the current values. */
export const EDITED_MEANWHILE_DIALOG_MESSAGE =
  "Someone else changed this while you were editing. Close it and open it again to see their changes.";

/** Tells someone whose page form is out of date how to see the current values. */
export const EDITED_MEANWHILE_PAGE_MESSAGE =
  "Someone else changed this while you were editing. Reload the page to see their changes.";

/**
 * Refuses to save a form if someone else changed what it edits after it opened. Call it in the
 * mutation before writing, with the values the form opened with as `opened`. Only fields in
 * `opened` or `next` are compared, so other changes to the record don't matter. The save goes
 * ahead if the caller sent no `opened`, or if `stored` already has everything in `next`.
 *
 * @throws `ConvexError` with `message`, which names no field and repeats no value.
 */
export function refuseIfEditedMeanwhile(
  stored: EditedValues,
  opened: EditedValues | undefined,
  next: EditedValues,
  message = EDITED_MEANWHILE_DIALOG_MESSAGE,
) {
  if (!opened) return;

  const storedHas = (values: EditedValues) =>
    Object.entries(values).every(([field, value]) => compareValues(stored[field], value) === 0);

  const untouched = Object.fromEntries(Object.keys(next).map((field) => [field, undefined]));

  if (!storedHas({ ...untouched, ...opened }) && !storedHas(next)) throw new ConvexError(message);
}
