import { accentForeground, deriveDarkAccent } from "@/lib/color";

// When an org has chosen an accent, drive the design-system primary tokens from
// it so every primary button, focus ring, and the dashboard sidebar highlight
// pick up the accent. The colour is applied per theme via a scoped stylesheet:
// the accent as chosen in light mode, and an auto-lightened variant in dark mode
// so it stays readable on the near-black background. Returns null when no accent
// is set, leaving the default brand primary in place.
//
// Consumers put `data-org-accent` on a wrapper element and render the returned
// CSS inside a `<style>`; custom properties then cascade to all descendants.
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
