import { LineSkeleton } from "@/components/line-skeleton";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import type { ReactNode } from "react";
import { CardTitleSkeleton, FormFieldSkeleton } from "./shared";

function ImageFieldSkeleton({ previewClassName }: { previewClassName: string }) {
  return (
    <Stack gap={2}>
      <LineSkeleton className="text-sm leading-none font-medium w-10" />
      <Row gap={4} className="items-center">
        <Skeleton className={previewClassName} />
        <Skeleton className="h-8 w-20 rounded-lg" />
      </Row>
    </Stack>
  );
}

function SettingsCardSkeleton({
  titleClassName,
  saveClassName,
  children,
}: {
  titleClassName: string;
  saveClassName: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitleSkeleton className={titleClassName} />
      </CardHeader>
      <CardContent>
        <Stack gap={4}>{children}</Stack>
      </CardContent>
      <CardFooter>
        <Skeleton className={`h-8 rounded-lg ${saveClassName}`} />
      </CardFooter>
    </Card>
  );
}

export function OrgSettingsSkeleton() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-24" />
        <LineSkeleton className="text-sm text-muted-foreground w-56" />
      </Stack>

      <SettingsCardSkeleton titleClassName="w-24" saveClassName="w-28">
        <FormFieldSkeleton />
        <Stack gap={2}>
          <LineSkeleton className="text-sm leading-none font-medium w-28" />
          <Skeleton className="h-32 w-full rounded-lg" />
        </Stack>
      </SettingsCardSkeleton>

      <SettingsCardSkeleton titleClassName="w-20" saveClassName="w-28">
        <ImageFieldSkeleton previewClassName="size-16 shrink-0 rounded-lg" />
        <ImageFieldSkeleton previewClassName="h-16 w-36 shrink-0 rounded-lg" />
        <Stack gap={2}>
          <LineSkeleton className="text-sm leading-none font-medium w-24" />
          <Row gap={2}>
            <Skeleton className="size-9 rounded-md" />
            <Skeleton className="h-8 w-32 rounded-lg" />
          </Row>
        </Stack>
      </SettingsCardSkeleton>

      <SettingsCardSkeleton titleClassName="w-12" saveClassName="w-24">
        <FormFieldSkeleton />
        <FormFieldSkeleton />
      </SettingsCardSkeleton>

      <SettingsCardSkeleton titleClassName="w-20" saveClassName="w-28">
        <FormFieldSkeleton />
      </SettingsCardSkeleton>

      <SettingsCardSkeleton titleClassName="w-24" saveClassName="w-32">
        <FormFieldSkeleton />
        <FormFieldSkeleton />
        <FormFieldSkeleton />
      </SettingsCardSkeleton>
    </Stack>
  );
}
