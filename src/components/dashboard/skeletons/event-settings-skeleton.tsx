import { LineSkeleton } from "@/components/line-skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Stack } from "@/components/layout";
import { CardTitleSkeleton, FormFieldSkeleton } from "./shared";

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
      <LineSkeleton className="text-2xl font-semibold tracking-tight w-32" />

      <div className="flex w-full gap-1 overflow-x-auto rounded-lg bg-muted p-[3px] sm:w-fit">
        {tabs.map((tab, index) => (
          <Skeleton
            key={tab}
            className={index === 0 ? "h-7 w-16 rounded-md bg-background" : "h-7 w-24 rounded-md"}
          />
        ))}
      </div>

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
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitleSkeleton className="w-28" />
        </CardHeader>
        <CardContent>
          <RichTextEditorSkeleton />
        </CardContent>
      </Card>

      <div>
        <Skeleton className="h-8 w-28 rounded-lg" />
      </div>
    </Stack>
  );
}
