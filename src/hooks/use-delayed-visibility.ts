import { useEffect, useState } from "react";

export const delayedReveal =
  "transition-opacity duration-150 ease-out starting:opacity-0 motion-reduce:transition-none";

export function useDelayedVisibility(active: boolean) {
  const [visible, setVisible] = useState(false);

  if (!active && visible) setVisible(false);

  useEffect(() => {
    if (!active) return;

    const timer = setTimeout(() => setVisible(true), 250);

    return () => clearTimeout(timer);
  }, [active]);

  return active && visible;
}
