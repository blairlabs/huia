import { useEffectEvent, useLayoutEffect, useRef } from "react";

/**
 * Passes `keep` each value a visitor changed in a server-rendered form before the page's code ran.
 * React leaves those values in the elements while it hydrates, but the next render writes the form's
 * own values over them. Give the returned ref to the form.
 *
 * It finds inputs by `name`, so a new kind of question needs a `name` on its input.
 */
export function useEarlyInput(keep: (name: string, value: string | boolean) => void) {
  const formRef = useRef<HTMLFormElement>(null);

  const keepChanged = useEffectEvent(() => {
    const form = formRef.current;

    if (!form) return;

    for (const input of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      "input[name]:not([type=checkbox]), textarea[name]",
    )) {
      if (input.value !== input.defaultValue) keep(input.name, input.value);
    }

    for (const box of form.querySelectorAll<HTMLInputElement>("input[name][type=checkbox]")) {
      if (box.checked !== box.defaultChecked) keep(box.name, box.checked);
    }
  });

  useLayoutEffect(() => keepChanged(), []);

  return formRef;
}
