import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { useModifierKeyLabel } from "@/hooks/use-modifier-key-label";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Container } from "@/components/layout";
import { cssVars } from "@/lib/css-vars";
import { cn } from "@/lib/utils";
import { AppSidebar } from "@/components/shell/app-sidebar";
import { DashboardBreadcrumbs } from "@/components/shell/dashboard-breadcrumbs";
import { DashboardNavigationProgress } from "@/components/shell/dashboard-navigation-progress";
import { ReconnectingNote } from "@/components/shell/reconnecting-note";
import { hasShellEntered, markShellEntered } from "@/components/shell/shell-entered";
import { useShellReveal } from "@/components/shell/use-shell-reveal";

/** Top-level dashboard frame rendering the collapsible sidebar, header breadcrumbs and navigation progress, optional Organisation accent CSS, and first-entry reveal state. */
export function DashboardLayout({
  children,
  accentCss,
  isOrgReady,
}: {
  children: ReactNode;
  accentCss?: string | null;
  isOrgReady: boolean;
}) {
  const modifierKey = useModifierKeyLabel();
  const [isEntering] = useState(() => !hasShellEntered());
  const isRevealed = useShellReveal(isEntering, isOrgReady);

  useEffect(markShellEntered, []);

  return (
    <div
      className={cn("flex w-full", isEntering && (isRevealed ? "shell-reveal" : "shell-pending"))}
    >
      <SidebarProvider style={cssVars({ "--sidebar-width": "calc(var(--spacing) * 60)" })}>
        {accentCss ? <style>{accentCss}</style> : null}
        <AppSidebar />
        <SidebarInset className="min-w-0 md:border md:border-border/80">
          <header className="flex h-10 shrink-0 items-center gap-1 border-b px-2">
            <Tooltip>
              <TooltipTrigger render={<SidebarTrigger className="size-6" />} />
              <TooltipPopup>
                Toggle sidebar{" "}
                <KbdGroup>
                  <Kbd>{modifierKey}</Kbd>
                  <Kbd>B</Kbd>
                </KbdGroup>
              </TooltipPopup>
            </Tooltip>
            <Separator orientation="vertical" className="mx-1.5 my-auto h-4" />
            <DashboardBreadcrumbs />
            <DashboardNavigationProgress />
            <ReconnectingNote />
          </header>
          <Container className="flex-1">{children}</Container>
        </SidebarInset>
      </SidebarProvider>
    </div>
  );
}
