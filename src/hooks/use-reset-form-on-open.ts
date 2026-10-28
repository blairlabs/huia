import { useEffect, useEffectEvent, useRef } from "react";

/**
 * Resets a dialog form when it opens, so a dialog closed without saving does not
 * reopen with abandoned edits. `wasOpen` starts as the current state, and reset
 * values are read through an effect event, so a discarded render cannot seed
 * stale values.
 */
export function useResetFormOnOpen<TFormData>(
  open: boolean,
  form: { reset: (values: TFormData) => void },
  defaultValues: TFormData,
  getDefaultValues?: () => TFormData,
) {
  const wasOpen = useRef(open);
  const readDefaultValues = useEffectEvent(() => getDefaultValues?.() ?? defaultValues);

  useEffect(() => {
    // Resets the form on the closed-to-open transition of a dialog; there is no event handler to hook.
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-event-handler, react-you-might-not-need-an-effect/no-pass-data-to-parent
    if (open && !wasOpen.current) form.reset(readDefaultValues());
    wasOpen.current = open;
  }, [open, form]);
}
