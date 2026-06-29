import type { ReactNode } from "react";
import { LineSkeleton } from "@/components/line-skeleton";
import { Container, Row, Stack } from "@/components/layout";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

function FormFieldSkeleton() {
  return (
    <Stack gap={2}>
      <LineSkeleton className="text-sm leading-none font-medium w-28" />
      <Skeleton className="h-8 w-full rounded-lg" />
    </Stack>
  );
}

export function PublicEventSkeleton() {
  return (
    <div className="min-h-svh">
      <Container as="header" size="3xl">
        <Row gap={2} className="items-center">
          <Skeleton className="size-6 shrink-0 rounded-md" />
          <LineSkeleton className="text-sm font-semibold tracking-tight w-24" />
        </Row>
      </Container>

      <Container as="main" size="3xl" className="py-0 pb-24">
        <Stack gap={6}>
          <Stack gap={2}>
            <LineSkeleton className="text-3xl font-semibold tracking-tight w-72" />
            <Row gap={2}>
              <Skeleton className="size-4 shrink-0 rounded-sm" />
              <LineSkeleton className="text-sm text-muted-foreground w-48" />
            </Row>
            <Row gap={2}>
              <Skeleton className="size-4 shrink-0 rounded-sm" />
              <LineSkeleton className="text-sm text-muted-foreground w-36" />
            </Row>
          </Stack>

          <Row gap={3}>
            <Skeleton className="h-9 w-28 rounded-lg" />
            <Skeleton className="h-9 w-24 rounded-lg" />
          </Row>

          <Stack gap={2}>
            <LineSkeleton className="text-base leading-6" />
            <LineSkeleton className="text-base leading-6" />
            <LineSkeleton className="text-base leading-6 w-3/4" />
          </Stack>
        </Stack>
      </Container>
    </div>
  );
}

function OrgBrandSkeleton({ className }: { className?: string }) {
  return (
    <Row gap={2} className={className}>
      <Skeleton className="size-6 shrink-0 rounded-md" />
      <LineSkeleton className="text-sm font-semibold tracking-tight w-24" />
    </Row>
  );
}

export function RegistrationSkeleton() {
  return (
    <Container size="xl">
      <OrgBrandSkeleton className="mb-8 items-center" />
      <Stack gap={6}>
        <Stack gap={1}>
          <LineSkeleton className="text-2xl font-semibold tracking-tight w-64" />
          <LineSkeleton className="text-sm text-muted-foreground w-72" />
        </Stack>

        <Card>
          <CardContent>
            <Stack gap={4}>
              <FormFieldSkeleton />
              <FormFieldSkeleton />
              <FormFieldSkeleton />
              <FormFieldSkeleton />
              <Skeleton className="h-8 w-44 rounded-lg" />
            </Stack>
          </CardContent>
        </Card>
      </Stack>
    </Container>
  );
}

/** Centered single-card skeleton with org brand header, used post-registration. */
function CenteredCardSkeleton({
  contentClassName,
  children,
}: {
  contentClassName?: string;
  children: ReactNode;
}) {
  return (
    <Container size="md" className="flex min-h-svh flex-col">
      <OrgBrandSkeleton className="mb-8 items-center" />
      <Card>
        <CardContent className={contentClassName}>
          <Stack gap={6} className="items-center text-center">
            {children}
          </Stack>
        </CardContent>
      </Card>
    </Container>
  );
}

export function SuccessSkeleton() {
  return (
    <CenteredCardSkeleton contentClassName="py-10">
      <Skeleton className="size-8 rounded-full" />
      <Stack gap={1} className="items-center">
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-48" />
        <LineSkeleton className="text-sm text-muted-foreground w-56" />
      </Stack>
    </CenteredCardSkeleton>
  );
}

export function TicketSkeleton() {
  return (
    <CenteredCardSkeleton contentClassName="py-8">
      <Stack gap={1} className="items-center">
        <Skeleton className="size-8 shrink-0 rounded-full" />
        <LineSkeleton className="text-sm text-muted-foreground w-24" />
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-48" />
        <LineSkeleton className="text-sm text-muted-foreground w-40" />
        <LineSkeleton className="text-sm text-muted-foreground w-36" />
      </Stack>
      <Skeleton className="size-[220px] max-w-full rounded-lg" />
      <Stack gap={0} className="items-center">
        <LineSkeleton className="text-sm font-medium w-32" />
        <LineSkeleton className="text-sm text-muted-foreground w-44" />
      </Stack>
      <LineSkeleton className="text-sm text-muted-foreground w-56" />
    </CenteredCardSkeleton>
  );
}
