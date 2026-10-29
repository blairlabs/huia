import type { CSSProperties } from "react";

export function cssVars(variables: Record<`--${string}`, string>): CSSProperties {
  return variables;
}
