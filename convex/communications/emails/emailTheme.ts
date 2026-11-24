import { pixelBasedPreset, type TailwindConfig } from "react-email";
import { accentForeground, contrastRatio, isValidHexColor } from "@/shared/color";

const MIN_BUTTON_CONTRAST = 4.5;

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

export function emailButtonForeground(accent: string): string {
  const candidate = accentForeground(accent);

  if (contrastRatio(accent, candidate) >= MIN_BUTTON_CONTRAST) return candidate;

  return contrastRatio(accent, "#000000") >= contrastRatio(accent, "#ffffff")
    ? "#000000"
    : "#ffffff";
}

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
