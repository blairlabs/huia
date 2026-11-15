import type { ReactNode } from "react";
import { Container } from "@/components/layout";
import { AuroraCover } from "@/components/public/aurora-cover";
import { PublicPage } from "@/components/public/public-page";
import { cn } from "@/lib/utils";

export const breadcrumbPillClassName =
  "w-fit max-w-full rounded-full bg-background/75 px-3 py-2 shadow-xs/5 ring-1 ring-border backdrop-blur-md";

export const coverHeights = {
  default: "h-56 sm:h-64",
  tall: "h-72 sm:h-80",
} as const;

export function PublicCoverLayout({
  org,
  breadcrumb,
  cover = "default",
  children,
}: {
  org: { accentColor?: string | null };
  breadcrumb: ReactNode;
  cover?: keyof typeof coverHeights;
  children: ReactNode;
}) {
  return (
    <PublicPage org={org}>
      <div className="relative min-h-svh">
        <AuroraCover className={cn("absolute inset-x-0 top-0", coverHeights[cover])} />
        <Container as="header" size="6xl" className="relative pb-0">
          <div className={breadcrumbPillClassName}>{breadcrumb}</div>
        </Container>
        <div className="relative">{children}</div>
      </div>
    </PublicPage>
  );
}
