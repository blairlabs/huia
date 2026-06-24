import type { ReactNode } from "react";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { RequireAuth } from "@/components/require-auth";
import { AppSidebar } from "./app-sidebar";
import { DashboardContentSkeleton } from "./skeletons";

export function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
        </header>
        <div className="mx-auto w-full max-w-5xl flex-1 p-6">
          {/* Shell paints immediately; only the content waits on auth. */}
          <RequireAuth fallback={<DashboardContentSkeleton />}>{children}</RequireAuth>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
