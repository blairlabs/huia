import { LineSkeleton } from "@/components/line-skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";

export function EventsListSkeleton({ showAction = true }: { showAction?: boolean }) {
  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-40" />
        {showAction ? <Skeleton className="h-8 w-24 rounded-lg" /> : null}
      </Row>
      <Stack gap={2}>
        {Array.from({ length: 4 }, (_, i) => (
          <Card key={i} className="py-0">
            <CardContent className="flex items-center justify-between py-4">
              <Stack gap={1}>
                <LineSkeleton className="text-sm font-medium w-48" />
                <LineSkeleton className="text-sm text-muted-foreground w-36" />
              </Stack>
              <Skeleton className="h-5 w-16 rounded-4xl" />
            </CardContent>
          </Card>
        ))}
      </Stack>
    </Stack>
  );
}
