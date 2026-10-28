import type { CSSProperties } from "react";

/** CSS custom properties, which React accepts at runtime but does not type. */
export function cssVars(variables: Record<`--${string}`, string>): CSSProperties {
  return variables;
}
