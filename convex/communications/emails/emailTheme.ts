import { pixelBasedPreset, type TailwindConfig } from "react-email";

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
  fontFamily: "Geist Variable",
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
