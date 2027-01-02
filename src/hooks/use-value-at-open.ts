import { useState } from "react";

/** Returns `value` as it was when `open` last became true, so live updates don't reach an open form. Follows `value` while closed. */
export function useValueAtOpen<T>(open: boolean, value: T): T {
  const [opening, setOpening] = useState({ open, value });

  if (opening.open !== open) setOpening({ open, value });

  return open ? opening.value : value;
}
