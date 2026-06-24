import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/primitives";
import { CardTitleSkeleton, StatGridSkeleton } from "./shared";

export function EventOverviewSkeleton() {
  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Stack gap={1}>
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-5 w-20 rounded-4xl" />
        </Stack>
        <Skeleton className="h-5 w-28" />
      </Row>

      <StatGridSkeleton count={3} columns="sm:grid-cols-3" />

      <Card>
        <CardHeader>
          <CardTitleSkeleton className="w-24" />
        </CardHeader>
        <CardContent>
          <Stack gap={4}>
            {Array.from({ length: 2 }, (_, i) => (
              <Row key={i} className="justify-between">
                <Stack gap={0}>
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-5 w-64" />
                </Stack>
                <Skeleton className="h-[18.4px] w-8 rounded-full" />
              </Row>
            ))}
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
