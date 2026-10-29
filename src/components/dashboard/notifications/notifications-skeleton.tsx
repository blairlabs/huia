import { LineSkeleton } from "@/components/line-skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Stack } from "@/components/layout";
import { CardTitleSkeleton, FormFieldSkeleton } from "@/components/dashboard/skeletons/shared";

export function NotificationsSkeleton() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-36" />
        <LineSkeleton className="text-sm text-muted-foreground w-80" />
      </Stack>

      {Array.from({ length: 2 }, (_, index) => (
        <Card key={index}>
          <CardHeader>
            <Stack gap={2}>
              <CardTitleSkeleton className="w-40" />
              <LineSkeleton className="text-sm text-muted-foreground w-64" />
            </Stack>
          </CardHeader>
          <CardContent>
            <Stack gap={4}>
              <FormFieldSkeleton />
              <Skeleton className="h-8 w-28 rounded-lg" />
            </Stack>
          </CardContent>
        </Card>
      ))}
    </Stack>
  );
}
