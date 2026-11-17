import { HeadContent, Scripts, createRootRouteWithContext } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import geistLatin from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";

import appCss from "@/styles.css?url";
import { AppAuthProvider } from "@/lib/auth";
import type { RouterContext } from "@/lib/router-context";
import { ThemeProvider } from "@/components/theme-provider";
import { ToastProvider } from "@/components/ui/toast";
import { NotFound } from "@/components/not-found";
import { RouteErrorScreen } from "@/components/route-error";
import { startErrorTrackingWhenIdle } from "@/lib/error-tracking";

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Lectern" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      {
        rel: "preload",
        href: geistLatin,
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
        <HeadContent />
      </head>
      <body>
        <ThemeProvider defaultTheme="system" storageKey="theme">
          <ToastProvider>
            <div className="isolate">
              <AppAuthProvider>{children}</AppAuthProvider>
            </div>
          </ToastProvider>
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}
