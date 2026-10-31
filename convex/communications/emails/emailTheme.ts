import { pixelBasedPreset, type TailwindConfig } from "react-email";

export const emailDesignTokens = {
  colors: {
    background: "#ffffff",
    foreground: "#09090b",
    muted: "#f4f4f5",
    "muted-foreground": "#71717b",
    border: "#e4e4e7",
    primary: "#c6005c",
    "primary-foreground": "#fdf2f8",
  },
  radius: "14px",
  fontFamily: "IBM Plex Sans Variable",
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
