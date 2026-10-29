import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Stack } from "@/components/layout";
import {
  CardTitleSkeleton,
  FormFieldSkeleton,
  SettingsTabsHeaderSkeleton,
} from "@/components/skeletons/skeleton-parts";

function RichTextEditorSkeleton() {
  return (
    <div className="rounded-md border">
      <div className="flex gap-1 border-b p-1">
        <Skeleton className="size-7 rounded-lg" />
        <Skeleton className="size-7 rounded-lg" />
        <Skeleton className="size-7 rounded-lg" />
      </div>
      <div className="p-3">
        <Skeleton className="h-40 w-full" />
      </div>
    </div>
  );
}

export function EventSettingsSkeleton({ showDanger = false }: { showDanger?: boolean }) {
  const tabs = showDanger
    ? ["General", "Publishing", "Pricing", "Registration", "Danger Zone"]
    : ["General", "Publishing", "Pricing", "Registration"];

  return (
    <Stack gap={6}>
      <SettingsTabsHeaderSkeleton tabs={tabs} />

      <Card>
        <CardHeader>
          <CardTitleSkeleton className="w-16" />
        </CardHeader>
        <CardContent>
          <Stack gap={4}>
            <FormFieldSkeleton />
            <FormFieldSkeleton />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormFieldSkeleton />
              <FormFieldSkeleton />
            </div>
            <FormFieldSkeleton />
            <FormFieldSkeleton />
            <Stack gap={2}>
              <CardTitleSkeleton className="w-28" />
              <RichTextEditorSkeleton />
            </Stack>
          </Stack>
        </CardContent>
        <CardFooter>
          <Skeleton className="h-8 w-28 rounded-lg" />
        </CardFooter>
      </Card>
    </Stack>
  );
}
