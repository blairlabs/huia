import {
  HeadContent,
  ScriptOnce,
  Scripts,
  createRootRouteWithContext,
} from "@tanstack/react-router";
import { useEffect } from "react";
import type { ReactNode } from "react";

import alloLatin from "@/assets/fonts/allo-rond85-latin-wght-normal.woff2?url";

import appCss from "@/styles.css?url";
import { AppAuthProvider } from "@/lib/auth";
import type { RouterContext } from "@/lib/router-context";
import { ThemeProvider } from "@/components/theme-provider";
import { ToastProvider } from "@/components/ui/toast";
import { ConvexReconnectingBanner } from "@/components/convex-reconnecting-banner";
import { NotFound } from "@/components/not-found";
import { RouteErrorScreen } from "@/components/route-error";
import { startErrorTrackingWhenIdle } from "@/lib/error-tracking";
import { publicEnvScript } from "@/lib/runtime-env";

/** Root route configuring document metadata, fonts, theme, toast and auth providers, the Convex reconnecting banner, and global error and not-found boundaries. */
export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Huia" },
      { name: "apple-mobile-web-app-title", content: "Huia" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", sizes: "32x32" },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "manifest", href: "/manifest.json" },
      {
        rel: "preload",
        href: alloLatin,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
    ],
  }),
  notFoundComponent: NotFound,
  errorComponent: RouteErrorScreen,
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  useEffect(startErrorTrackingWhenIdle, []);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <ScriptOnce>{publicEnvScript()}</ScriptOnce>
        <HeadContent />
        <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#161616" media="(prefers-color-scheme: dark)" />
      </head>
      <body>
        <ThemeProvider defaultTheme="system" storageKey="theme">
          <ToastProvider>
            <div className="isolate">
              <AppAuthProvider>{children}</AppAuthProvider>
            </div>
            <ConvexReconnectingBanner />
          </ToastProvider>
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}
