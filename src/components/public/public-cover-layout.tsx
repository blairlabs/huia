import type { ReactNode } from "react";
import { Container } from "@/components/layout";
import { AuroraCover } from "@/components/public/aurora-cover";
import { PublicPage } from "@/components/public/public-page";
import { cn } from "@/lib/utils";
import { breadcrumbPillClassName, coverHeights } from "@/components/public/public-cover-styles";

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
