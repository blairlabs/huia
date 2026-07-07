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
  return (
    <SidebarProvider data-org-accent>
      {accentCss ? <style>{accentCss}</style> : null}
      <AppSidebar />
      <SidebarInset>
        <BrowserWarningBanner />
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator
            orientation="vertical"
            className="mx-1 data-vertical:h-4 data-vertical:self-center"
          />
          <DashboardBreadcrumbs />
        </header>
        <Container className="flex-1">{children}</Container>
      </SidebarInset>
    </SidebarProvider>
  );
}
