import { LineSkeleton } from "@/components/line-skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { CardTitleSkeleton } from "./shared";

export function CheckInSkeleton() {
  return (
    <Stack gap={6}>
      <LineSkeleton className="text-2xl font-semibold tracking-tight w-32" />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitleSkeleton className="w-28" />
          </CardHeader>
          <CardContent>
            <Skeleton className="aspect-square w-full rounded-lg" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitleSkeleton className="w-32" />
          </CardHeader>
          <CardContent>
            <Stack gap={3}>
              <Skeleton className="h-8 w-full rounded-lg" />
              <Stack gap={2} className="max-h-96 overflow-hidden">
                {Array.from({ length: 4 }, (_, i) => (
                  <Row key={i} className="justify-between rounded-md border p-2">
                    <Stack gap={0}>
                      <LineSkeleton className="text-sm font-medium w-32" />
                      <LineSkeleton className="text-sm text-muted-foreground w-44" />
                    </Stack>
                    <Skeleton className="h-7 w-20 rounded-lg" />
                  </Row>
                ))}
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      </div>
    </Stack>
  );
}
