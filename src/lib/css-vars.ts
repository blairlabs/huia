import type { CSSProperties } from "react";

/** Types a map of CSS custom properties (`--*`) as React `CSSProperties` for inline `style` props. */
export function cssVars(variables: Record<`--${string}`, string>): CSSProperties {
  return variables;
}
