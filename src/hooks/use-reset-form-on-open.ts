import { useEffect, useEffectEvent, useRef } from "react";

/**
 * Resets a dialog form when it transitions from closed to open, so a dialog
 * closed without saving does not reopen with the abandoned edits.
 *
 * `wasOpen` starts as the current open state, so a dialog mounted already open
 * keeps the values its form was created with. Reset values are read through an
 * effect event, so a render React discards cannot seed the form with stale
 * values.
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
    if (open && !wasOpen.current) form.reset(readDefaultValues());
    wasOpen.current = open;
  }, [open, form]);
}
