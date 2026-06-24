import { LineSkeleton } from "@/components/line-skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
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
  return (
    <Stack gap={6}>
      <LineSkeleton className="text-2xl font-semibold tracking-tight w-32" />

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

      <Card>
        <CardHeader>
          <CardTitleSkeleton className="w-24" />
        </CardHeader>
        <CardContent>
          <Stack gap={4}>
            {Array.from({ length: 2 }, (_, i) => (
              <Row key={i} className="justify-between">
                <Stack gap={0}>
                  <LineSkeleton className="text-sm leading-none font-medium w-32" />
                  <LineSkeleton className="text-sm text-muted-foreground w-64" />
                </Stack>
                <Skeleton className="h-[18.4px] w-8 rounded-full" />
              </Row>
            ))}
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitleSkeleton className="w-28" />
        </CardHeader>
        <CardContent>
          <Stack gap={4}>
            <Row className="justify-between">
              <Stack gap={0}>
                <LineSkeleton className="text-sm leading-none font-medium w-32" />
                <LineSkeleton className="text-sm text-muted-foreground w-72" />
              </Stack>
              <Skeleton className="h-7 w-20 rounded-lg" />
            </Row>
            <Stack gap={2}>
              {Array.from({ length: 2 }, (_, i) => (
                <Card key={i} className="py-0">
                  <CardContent className="flex items-center justify-between py-3">
                    <Row gap={2}>
                      <LineSkeleton className="text-sm font-medium w-36" />
                      <Skeleton className="h-5 w-16 rounded-4xl" />
                    </Row>
                    <Skeleton className="size-7 rounded-lg" />
                  </CardContent>
                </Card>
              ))}
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <div>
        <Skeleton className="h-8 w-28 rounded-lg" />
      </div>

      {showDanger ? (
        <Card>
          <CardHeader>
            <CardTitleSkeleton className="w-24" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-8 w-24 rounded-lg" />
          </CardContent>
        </Card>
      ) : null}
    </Stack>
  );
}
