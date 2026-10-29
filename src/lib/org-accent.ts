import { accentForeground, deriveDarkAccent } from "@/lib/color";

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
