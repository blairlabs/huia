import { hexToOklch, oklchToHex, oklchToSrgb, rgbToHex } from "@/lib/color";
import { accentForeground, contrastRatio } from "@/shared/color";
import { THEME_DARK_BACKGROUND, THEME_DARK_CARD } from "@/features/organization/theme-colors";

const DARK_SURFACES = [THEME_DARK_BACKGROUND, THEME_DARK_CARD].map(oklchToHex);
const DARK_ACCENT_LIGHTNESS_FLOOR = 0.62;
const NEAR_BLACK_LIGHTNESS_LIMIT = 0.25;
const MIN_CONTROL_CONTRAST = 3;
const MIN_LABEL_CONTRAST = 4.5;

function hasDarkSurfaceContrast(color: string): boolean {
  return DARK_SURFACES.every((surface) => contrastRatio(color, surface) >= MIN_CONTROL_CONTRAST);
}

/** Derives a dark-mode accent hex colour and contrasting foreground (`#000000` or `accentForeground`) meeting minimum control contrast against dark surfaces and label contrast against the accent. */
export function deriveDarkAccent(accent: string) {
  const { l, c, h } = hexToOklch(accent);
  const progress = Math.min(l / NEAR_BLACK_LIGHTNESS_LIMIT, 1) ** 2;
  const blend = progress ** 2 * (3 - 2 * progress);
  const lightness = Math.max(l, 1 - (1 - DARK_ACCENT_LIGHTNESS_FLOOR) * blend);

  const atLightness = (target: number) => {
    const [r, g, b] = oklchToSrgb({ l: target, c, h });

    return rgbToHex({ r: r * 255, g: g * 255, b: b * 255 });
  };

  let color = l === lightness ? accent : atLightness(lightness);

  if (!hasDarkSurfaceContrast(color)) {
    let low = lightness;
    let high = 1;

    color = "#ffffff";

    for (let step = 0; step < 8; step++) {
      const mid = (low + high) / 2;
      const candidate = atLightness(mid);

      if (hasDarkSurfaceContrast(candidate)) {
        high = mid;
        color = candidate;
      } else {
        low = mid;
      }
    }
  }

  const foreground = accentForeground(color);

  return {
    color,
    foreground: contrastRatio(color, foreground) >= MIN_LABEL_CONTRAST ? foreground : "#000000",
  };
}

function accentVars(color: string, foreground: string): string {
  return (
    `--primary:${color};--primary-foreground:${foreground};--ring:${color};` +
    `--sidebar-primary:${color};--sidebar-primary-foreground:${foreground};`
  );
}

/** Builds light and dark CSS custom property rules (`--primary`, `--ring`, `--sidebar-primary` and foregrounds) for the Organisation's `accentColor`, or `null` when unset. */
export function orgAccentCss(org: { accentColor?: string | null }): string | null {
  const light = org.accentColor;

  if (!light) return null;
  const dark = deriveDarkAccent(light);

  return `:root,.light{${accentVars(light, accentForeground(light))}} .dark{${accentVars(dark.color, dark.foreground)}}`;
}
