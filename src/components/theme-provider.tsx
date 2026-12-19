import { ScriptOnce } from "@tanstack/react-router";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { Result } from "effect";
import { persistTheme } from "@/components/theme-storage";
import { ThemeProviderContext } from "@/components/theme-context";
import type { ResolvedTheme, Theme } from "@/components/theme-context";

function getThemeScript(storageKey: string, defaultTheme: Theme) {
  const key = JSON.stringify(storageKey);
  const fallback = JSON.stringify(defaultTheme);

  return `(function(){try{var t=localStorage.getItem(${key});if(t!=='light'&&t!=='dark'&&t!=='system'){t=${fallback}}var d=matchMedia('(prefers-color-scheme: dark)').matches;var r=t==='system'?(d?'dark':'light'):t;var e=document.documentElement;e.classList.add(r);e.style.colorScheme=r}catch(e){}})();`;
}

function subscribeToSystemTheme(onChange: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", onChange);

  return () => media.removeEventListener("change", onChange);
}

function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function serverPrefersDark(): boolean {
  return false;
}

const themeListeners = new Set<() => void>();

function subscribeToTheme(onChange: () => void): () => void {
  themeListeners.add(onChange);
  window.addEventListener("storage", onChange);

  return () => {
    themeListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function notifyTheme(): void {
  for (const listener of themeListeners) listener();
}

const unsavedThemes = new Map<string, Theme>();

function readTheme(storageKey: string, defaultTheme: Theme): Theme {
  const unsaved = unsavedThemes.get(storageKey);

  if (unsaved) return unsaved;

  try {
    const stored = localStorage.getItem(storageKey);

    return stored === "light" || stored === "dark" || stored === "system" ? stored : defaultTheme;
  } catch {
    return defaultTheme;
  }
}

function resolveTheme(theme: Theme, prefersDark: boolean): ResolvedTheme {
  if (theme !== "system") return theme;

  return prefersDark ? "dark" : "light";
}

function applyTheme(resolved: ResolvedTheme) {
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(resolved);
  root.style.colorScheme = resolved;
}

/** Provides theme state persisted in `localStorage`, resolves `"system"` against OS colour-scheme preference, and applies the active theme class before hydration. */
export function ThemeProvider({
  children,
  defaultTheme = "system",
  storageKey = "theme",
}: {
  children: ReactNode;
  defaultTheme?: Theme;
  storageKey?: string;
}) {
  const theme = useSyncExternalStore(
    subscribeToTheme,
    () => readTheme(storageKey, defaultTheme),
    () => defaultTheme,
  );

  const prefersDark = useSyncExternalStore(
    subscribeToSystemTheme,
    systemPrefersDark,
    serverPrefersDark,
  );

  const resolvedTheme = resolveTheme(theme, prefersDark);

  useEffect(() => {
    applyTheme(resolvedTheme);
  }, [resolvedTheme]);

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      setTheme: (next: Theme) => {
        const persisted = persistTheme(() => localStorage, storageKey, next);

        if (Result.isFailure(persisted)) unsavedThemes.set(storageKey, next);
        else unsavedThemes.delete(storageKey);

        notifyTheme();
      },
    }),
    [theme, resolvedTheme, storageKey],
  );

  return (
    <ThemeProviderContext value={value}>
      <ScriptOnce>{getThemeScript(storageKey, defaultTheme)}</ScriptOnce>
      {children}
    </ThemeProviderContext>
  );
}
