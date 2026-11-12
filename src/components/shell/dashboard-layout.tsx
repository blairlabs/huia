import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { useModifierKeyLabel } from "@/hooks/use-modifier-key-label";
import type { ReactNode } from "react";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Container } from "@/components/layout";
import { AppSidebar } from "./app-sidebar";
import { BrowserWarningBanner } from "./browser-warning-banner";
import { DashboardBreadcrumbs } from "./dashboard-breadcrumbs";

export function DashboardLayout({
  children,
  accentCss,
}: {
  children: ReactNode;
  accentCss?: string | null;
}) {
  const modifierKey = useModifierKeyLabel();

  return (
    <SidebarProvider>
      {accentCss ? <style>{accentCss}</style> : null}
      <AppSidebar />
      <SidebarInset>
        <BrowserWarningBanner />
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <Tooltip>
            <TooltipTrigger render={<SidebarTrigger className="-ml-1" />} />
            <TooltipPopup>
              Toggle sidebar{" "}
              <KbdGroup>
                <Kbd>{modifierKey}</Kbd>
                <Kbd>B</Kbd>
              </KbdGroup>
            </TooltipPopup>
          </Tooltip>
          <Separator orientation="vertical" className="mx-1 my-auto h-4" />
          <DashboardBreadcrumbs />
        </header>
        <Container className="flex-1">{children}</Container>
      </SidebarInset>
    </SidebarProvider>
  );
}
