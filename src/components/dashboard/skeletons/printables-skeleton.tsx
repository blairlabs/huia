import { Card, CardAction, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LineSkeleton } from "@/components/line-skeleton";
import { Stack } from "@/components/layout";
import { CardTitleSkeleton } from "@/components/dashboard/skeletons/shared";

export function PrintablesSkeleton() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-36" />
        <LineSkeleton className="text-sm text-muted-foreground w-64" />
      </Stack>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <Stack gap={6}>
          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-14" />
            </CardHeader>
            <CardContent>
              <Stack gap={4}>
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={`sheet-control-${i}`} className="h-8 w-full rounded-lg" />
                ))}
              </Stack>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-16" />
            </CardHeader>
            <CardContent>
              <Stack gap={4}>
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={`badge-control-${i}`} className="h-8 w-full rounded-lg" />
                ))}
              </Stack>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-24" />
            </CardHeader>
            <CardContent>
              <Stack gap={4}>
                <Skeleton className="h-8 w-full rounded-lg" />
              </Stack>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-28" />
              <CardAction>
                <Skeleton className="h-5 w-9 rounded-full" />
              </CardAction>
            </CardHeader>
            <CardContent>
              <Stack gap={4}>
                {Array.from({ length: 2 }, (_, i) => (
                  <Skeleton key={`accent-control-${i}`} className="h-8 w-full rounded-lg" />
                ))}
              </Stack>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-24" />
              <CardAction>
                <Skeleton className="h-5 w-9 rounded-full" />
              </CardAction>
            </CardHeader>
            <CardContent>
              <Stack gap={4}>
                {Array.from({ length: 3 }, (_, i) => (
                  <Skeleton key={`cut-guide-control-${i}`} className="h-8 w-full rounded-lg" />
                ))}
              </Stack>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-32" />
              <CardAction>
                <Skeleton className="h-5 w-9 rounded-full" />
              </CardAction>
            </CardHeader>
            <CardContent>
              <Stack gap={4}>
                {Array.from({ length: 3 }, (_, i) => (
                  <Skeleton key={`org-logo-control-${i}`} className="h-8 w-full rounded-lg" />
                ))}
              </Stack>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-28" />
              <CardAction>
                <Skeleton className="h-5 w-9 rounded-full" />
              </CardAction>
            </CardHeader>
            <CardContent>
              <Stack gap={4}>
                {Array.from({ length: 3 }, (_, i) => (
                  <Skeleton key={`sponsor-logo-control-${i}`} className="h-8 w-full rounded-lg" />
                ))}
                <Skeleton className="h-24 w-full rounded-lg" />
              </Stack>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-12" />
            </CardHeader>
            <CardContent>
              <Stack gap={4}>
                <div className="flex items-center justify-between gap-3">
                  <LineSkeleton className="text-sm text-muted-foreground w-40" />
                  <Skeleton className="h-8 w-24 rounded-lg" />
                </div>
                {Array.from({ length: 2 }, (_, i) => (
                  <Skeleton key={`line-control-${i}`} className="h-24 w-full rounded-lg" />
                ))}
              </Stack>
            </CardContent>
          </Card>

          <Skeleton className="h-8 w-full rounded-lg" />

          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-28" />
            </CardHeader>
            <CardContent>
              <Stack gap={2}>
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={`participant-${i}`} className="h-10 w-full rounded-lg" />
                ))}
              </Stack>
            </CardContent>
          </Card>
        </Stack>

        <Stack gap={6} className="lg:sticky lg:top-6 self-start">
          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-20" />
            </CardHeader>
            <CardContent>
              <Skeleton className="mx-auto aspect-[90/54] w-full max-w-sm rounded-lg" />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitleSkeleton className="w-24" />
              <LineSkeleton className="text-sm text-muted-foreground w-40" />
            </CardHeader>
            <CardContent>
              <LineSkeleton className="text-sm w-48" />
            </CardContent>
            <CardFooter>
              <div className="flex w-full gap-2">
                <Skeleton className="h-8 flex-1 rounded-lg" />
                <Skeleton className="h-8 flex-1 rounded-lg" />
              </div>
            </CardFooter>
          </Card>
        </Stack>
      </div>
    </Stack>
  );
}
