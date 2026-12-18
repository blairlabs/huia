import { createContext, use } from "react";

/** User-selectable colour theme preference, including `"system"` to follow OS appearance. */
export type Theme = "dark" | "light" | "system";

/** Concrete colour theme applied to the document after resolving `"system"`. */
export type ResolvedTheme = "dark" | "light";

type ThemeProviderState = {
  theme: Theme;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: Theme) => void;
};

/** React context holding the current `theme`, `resolvedTheme`, and `setTheme` setter, or `undefined` outside a `ThemeProvider`. */
export const ThemeProviderContext = createContext<ThemeProviderState | undefined>(undefined);

/** Returns the current `theme`, `resolvedTheme`, and `setTheme` from `ThemeProviderContext`; throws if called outside a `ThemeProvider`. */
export function useTheme() {
  const context = use(ThemeProviderContext);

  if (context === undefined) throw new Error("useTheme must be used within a ThemeProvider");

  return context;
}
