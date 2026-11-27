import { useEffect, useState } from "react";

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
