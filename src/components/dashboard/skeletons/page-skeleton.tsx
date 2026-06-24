import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Stack } from "@/components/primitives";
import { CardTitleSkeleton, FormFieldSkeleton } from "./shared";

export function PageSkeleton() {
  return (
    <Stack gap={6}>
      <Skeleton className="h-8 w-40" />
      <Card>
        <CardHeader>
          <CardTitleSkeleton />
        </CardHeader>
        <CardContent>
          <Stack gap={4}>
            <FormFieldSkeleton />
            <FormFieldSkeleton />
            <FormFieldSkeleton className="w-32" />
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
