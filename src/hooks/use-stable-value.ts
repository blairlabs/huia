import { useState } from "react";

/**
 * Returns the value from an earlier render while `isEqual(earlier, value)` holds, so a memo keyed on the result skips
 * changes it does not read (a new array with the same entries, a count it ignores).
 */
export function useStableValue<T>(value: T, isEqual: (earlier: T, next: T) => boolean): T {
  const [stable, setStable] = useState(value);

  if (stable === value || isEqual(stable, value)) return stable;

  setStable(value);

  return value;
}
