import { LineSkeleton } from "@/components/line-skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";

export function DiscountCodesTableSkeleton() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-40" />
        <LineSkeleton className="text-sm text-muted-foreground w-96 max-w-full" />
      </Stack>
      <Row className="justify-between">
        <LineSkeleton className="text-sm text-muted-foreground w-20" />
        <Skeleton className="h-8 w-24 rounded-lg" />
      </Row>
      <Card>
        <CardContent className="py-4">
          <Stack gap={2}>
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full rounded-lg" />
            ))}
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
