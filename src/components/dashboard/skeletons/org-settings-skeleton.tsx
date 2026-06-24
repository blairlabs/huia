import { LineSkeleton } from "@/components/line-skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { CardTitleSkeleton, FormFieldSkeleton } from "./shared";

export function OrgSettingsSkeleton({ showDanger = false }: { showDanger?: boolean }) {
  return (
    <Stack gap={6}>
      <LineSkeleton className="text-2xl font-semibold tracking-tight w-32" />
      <Card>
        <CardHeader>
          <CardTitleSkeleton className="w-20" />
        </CardHeader>
        <CardContent>
          <Stack gap={4}>
            <FormFieldSkeleton />
            <Stack gap={2}>
              <LineSkeleton className="text-sm leading-none font-medium w-24" />
              <Row gap={2}>
                <Skeleton className="size-9 rounded-md" />
                <Skeleton className="h-8 w-32 rounded-lg" />
              </Row>
            </Stack>
            <div>
              <Skeleton className="h-8 w-28 rounded-lg" />
            </div>
          </Stack>
        </CardContent>
      </Card>

      {showDanger ? (
        <Card>
          <CardHeader>
            <CardTitleSkeleton className="w-24" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-8 w-36 rounded-lg" />
          </CardContent>
        </Card>
      ) : null}
    </Stack>
  );
}
