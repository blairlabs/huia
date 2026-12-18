import type { ReactNode } from "react";
import { LineSkeleton } from "@/components/line-skeleton";
import { Container, Row, Stack } from "@/components/layout";
import { Card, CardPanel } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { breadcrumbPillClassName } from "@/components/public/public-cover-styles";

function PublicBreadcrumbSkeleton({ className }: { className?: string }) {
  return (
    <Row gap={2} className={className}>
      <Skeleton className="size-5 shrink-0 rounded-full" />
      <LineSkeleton className="w-24 text-sm" />
      <LineSkeleton className="w-3 text-sm" />
      <LineSkeleton className="w-32 text-sm" />
    </Row>
  );
}

function CenteredCardSkeleton({
  cardClassName,
  contentClassName,
  actions,
  children,
}: {
  cardClassName?: string;
  contentClassName?: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="delayed-reveal">
      <Container size="6xl" className="relative pb-0">
        <div className={breadcrumbPillClassName}>
          <PublicBreadcrumbSkeleton className="items-center" />
        </div>
      </Container>
      <Container size="md" className="relative pt-10 pb-24 sm:pt-16">
        <Stack gap={6}>
          <Card className={cardClassName}>
            <CardPanel className={contentClassName}>
              <Stack gap={6} className="items-center text-center">
                {children}
              </Stack>
            </CardPanel>
          </Card>
          {actions}
        </Stack>
      </Container>
    </div>
  );
}

/** Delayed-reveal skeleton placeholder for confirmation and checkout success cards. */
export function SuccessSkeleton() {
  return (
    <CenteredCardSkeleton contentClassName="py-10" actions={null}>
      <Skeleton className="size-8 rounded-full" />
      <Stack gap={1} className="items-center">
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-48" />
        <LineSkeleton className="text-sm text-muted-foreground w-56" />
      </Stack>
    </CenteredCardSkeleton>
  );
}

/** Delayed-reveal skeleton placeholder for a Ticket page, including the light-themed QR card and action row. */
export function TicketSkeleton() {
  return (
    <CenteredCardSkeleton
      cardClassName="light"
      contentClassName="py-8"
      actions={
        <Row gap={2}>
          <Skeleton className="h-10 flex-1 rounded-lg sm:h-9" />
          <Skeleton className="size-10 rounded-lg sm:size-9" />
        </Row>
      }
    >
      <Stack gap={1} className="items-center">
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-48" />
        <LineSkeleton className="text-sm text-muted-foreground w-40" />
        <LineSkeleton className="text-sm text-muted-foreground w-36" />
      </Stack>
      <Stack gap={3} className="items-center">
        <Skeleton className="size-[232px] max-w-full rounded-2xl" />
        <LineSkeleton className="text-xs text-muted-foreground w-56" />
      </Stack>
      <Stack gap={0} className="items-center">
        <LineSkeleton className="text-sm font-medium w-32" />
        <LineSkeleton className="text-sm text-muted-foreground w-44" />
      </Stack>
    </CenteredCardSkeleton>
  );
}
