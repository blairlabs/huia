import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/primitives";

export function EventsListSkeleton({ showAction = true }: { showAction?: boolean }) {
  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Skeleton className="h-8 w-40" />
        {showAction ? <Skeleton className="h-8 w-24" /> : null}
      </Row>
      <Stack gap={2}>
        {Array.from({ length: 4 }, (_, i) => (
          <Card key={i} className="py-0">
            <CardContent className="flex items-center justify-between py-4">
              <Stack gap={1}>
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-5 w-36" />
              </Stack>
              <Skeleton className="h-5 w-16 rounded-4xl" />
            </CardContent>
          </Card>
        ))}
      </Stack>
    </Stack>
  );
}
