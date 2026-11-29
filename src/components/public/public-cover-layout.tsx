import type { ReactNode } from "react";
import { Container } from "@/components/layout";
import { breadcrumbPillClassName } from "@/components/public/public-cover-styles";

export function PublicCoverLayout({
  breadcrumb,
  children,
}: {
  breadcrumb: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <Container as="header" size="6xl" className="relative pb-0">
        <div className={breadcrumbPillClassName}>{breadcrumb}</div>
      </Container>
      <div className="relative flex flex-1 flex-col">{children}</div>
    </>
  );
}
