import { accentForeground, deriveDarkAccent } from "@/lib/color";

// Drives the design-system primary tokens from the org's accent, so buttons, focus
// rings and the sidebar highlight pick it up: the chosen colour in light mode and
// an auto-lightened variant in dark mode. Returns null when no accent is set.
// Consumers put `data-org-accent` on a wrapper and render the CSS in a `<style>`.
function accentVars(color: string): string {
  const fg = accentForeground(color);

  return (
    `--primary:${color};--primary-foreground:${fg};--ring:${color};` +
    `--sidebar-primary:${color};--sidebar-primary-foreground:${fg};`
  );
}

export function orgAccentCss(org: { accentColor?: string | null }): string | null {
  const light = org.accentColor;

  if (!light) return null;
  const dark = deriveDarkAccent(light);

  return `[data-org-accent]{${accentVars(light)}} .dark [data-org-accent]{${accentVars(dark)}}`;
}
