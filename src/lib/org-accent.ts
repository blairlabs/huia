import type { CSSProperties } from "react";

// Default accent when an org has not chosen one; matches the fallback used by the
// branding form and colour picker.
const DEFAULT_ACCENT = "#18181b";

// Relative luminance per WCAG, used to choose a readable foreground colour for
// text sitting on top of the accent (e.g. the register/submit buttons).
function relativeLuminance(hex: string): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

// Dark text on light accents, white text on dark accents. Falls back to white
// for any value that isn't a parseable `#rrggbb` hex.
export function accentForeground(accentColor: string): string {
  return relativeLuminance(accentColor) > 0.4 ? "#18181b" : "#ffffff";
}

// Shared style object exposing the accent and a contrasting foreground as CSS
// custom properties, so public pages stay in sync instead of hardcoding both.
export function getAccentStyle(org: { accentColor?: string | null }): CSSProperties {
  const accentColor = org.accentColor ?? DEFAULT_ACCENT;
  return {
    "--org-accent": accentColor,
    "--org-accent-foreground": accentForeground(accentColor),
  } as CSSProperties;
}
