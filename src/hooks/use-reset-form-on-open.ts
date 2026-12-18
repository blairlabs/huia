import { useEffect, useEffectEvent, useRef } from "react";

/** Resets `form` on the closed-to-open transition (`false` -> `true`), preferring `getDefaultValues()` over `defaultValues` when provided. */
export function useResetFormOnOpen<TFormData>(
  open: boolean,
  form: { reset: (values: TFormData) => void },
  defaultValues: TFormData,
  getDefaultValues?: () => TFormData,
) {
  const wasOpen = useRef(open);
  const readDefaultValues = useEffectEvent(() => getDefaultValues?.() ?? defaultValues);

  useEffect(() => {
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-event-handler, react-you-might-not-need-an-effect/no-pass-data-to-parent -- Resetting on the closed-to-open transition has no event handler to hook.
    if (open && !wasOpen.current) form.reset(readDefaultValues());
    wasOpen.current = open;
  }, [open, form]);
}
