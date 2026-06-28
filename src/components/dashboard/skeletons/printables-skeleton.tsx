import { Card, CardAction, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LineSkeleton } from "@/components/line-skeleton";
import { Stack } from "@/components/layout";
import { CardTitleSkeleton } from "@/components/dashboard/skeletons/shared";

function ControlCardSkeleton({
  titleWidth,
  count,
  keyPrefix,
  toggle,
  children,
}: {
  titleWidth: string;
  count: number;
  keyPrefix: string;
  toggle?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitleSkeleton className={titleWidth} />
        {toggle ? (
          <CardAction>
            <Skeleton className="h-5 w-9 rounded-full" />
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          {Array.from({ length: count }, (_, i) => (
            <Skeleton key={`${keyPrefix}-${i}`} className="h-8 w-full rounded-lg" />
          ))}
          {children}
        </Stack>
      </CardContent>
    </Card>
  );
}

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

          <ControlCardSkeleton titleWidth="w-14" count={4} keyPrefix="sheet" />
          <ControlCardSkeleton titleWidth="w-16" count={5} keyPrefix="badge" />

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

          <ControlCardSkeleton titleWidth="w-32" count={4} keyPrefix="org-logo" toggle />
          <ControlCardSkeleton titleWidth="w-28" count={4} keyPrefix="sponsor-logo" toggle>
            <Skeleton className="h-24 w-full rounded-lg" />
          </ControlCardSkeleton>
          <ControlCardSkeleton titleWidth="w-28" count={3} keyPrefix="accent" toggle />
          <ControlCardSkeleton titleWidth="w-24" count={2} keyPrefix="cut-guide" toggle />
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
              <LineSkeleton
                data-slot="card-description"
                className="text-sm text-muted-foreground w-40"
              />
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
