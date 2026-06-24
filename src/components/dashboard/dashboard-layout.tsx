import type { ReactNode } from "react";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { RequireAuth } from "@/components/require-auth";
import { AppSidebar } from "./app-sidebar";

export function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            <SidebarTrigger className="-ml-1" />
          </header>
          <div className="mx-auto w-full max-w-5xl flex-1 p-6">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </RequireAuth>
  );
}
