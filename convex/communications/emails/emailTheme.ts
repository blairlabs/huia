import { pixelBasedPreset } from "react-email";
import type { TailwindConfig } from "react-email";
import { accentForeground, contrastRatio, isValidHexColor } from "@/shared/color";

const MIN_BUTTON_CONTRAST = 4.5;

/** Base colour, radius, and font tokens shared across all React Email templates. */
export const emailDesignTokens = {
  colors: {
    background: "#ffffff",
    foreground: "#262626",
    muted: "#f5f5f5",
    "muted-foreground": "#686868",
    border: "#ebebeb",
    primary: "#262626",
    "primary-foreground": "#fafafa",
  },
  radius: "10px",
  fontFamily: "Allo",
} as const;

const FALLBACK_FONTS = ["-apple-system", "Segoe UI", "Roboto", "Helvetica", "Arial", "sans-serif"];

const EMAIL_WIDTH = "480px";

/** Default React Email Tailwind configuration built from `emailDesignTokens`. */
export const emailTailwindConfig: TailwindConfig = {
  presets: [pixelBasedPreset],
  theme: {
    colors: emailDesignTokens.colors,
    extend: {
      borderRadius: { lg: emailDesignTokens.radius },
      fontFamily: { sans: [emailDesignTokens.fontFamily, ...FALLBACK_FONTS] },
      maxWidth: { email: EMAIL_WIDTH },
    },
  },
};

/** Choose a foreground hex colour against `accent` that meets at least a 4.5:1 contrast ratio, falling back to `#000000` or `#ffffff`. */
export function emailButtonForeground(accent: string): string {
  const candidate = accentForeground(accent);

  if (contrastRatio(accent, candidate) >= MIN_BUTTON_CONTRAST) return candidate;

  return contrastRatio(accent, "#000000") >= contrastRatio(accent, "#ffffff")
    ? "#000000"
    : "#ffffff";
}

/** Build a Tailwind configuration with `primary` and `primary-foreground` overridden by a valid hex `accentColor`, or fall back to `emailTailwindConfig`. */
export function emailTailwindConfigFor(accentColor?: string | null): TailwindConfig {
  const accent = accentColor && isValidHexColor(accentColor) ? accentColor.toLowerCase() : null;

  if (!accent) return emailTailwindConfig;

  return {
    ...emailTailwindConfig,
    theme: {
      ...emailTailwindConfig.theme,
      colors: {
        ...emailDesignTokens.colors,
        primary: accent,
        "primary-foreground": emailButtonForeground(accent),
      },
    },
  };
}
