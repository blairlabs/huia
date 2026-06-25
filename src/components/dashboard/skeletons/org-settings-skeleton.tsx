import { LineSkeleton } from "@/components/line-skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { CardTitleSkeleton, FormFieldSkeleton } from "./shared";

export function OrgSettingsSkeleton({
  showDanger = false,
  showMembership = true,
}: {
  showDanger?: boolean;
  showMembership?: boolean;
}) {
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
              <LineSkeleton className="text-sm leading-none font-medium w-10" />
              <Row gap={4} className="items-center">
                <Skeleton className="size-16 shrink-0 rounded-lg" />
                <Skeleton className="h-8 w-20 rounded-lg" />
              </Row>
            </Stack>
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

      {showMembership ? (
        <Card>
          <CardHeader>
            <CardTitleSkeleton className="w-24" />
          </CardHeader>
          <CardContent>
            <Stack gap={3}>
              <LineSkeleton className="text-sm text-muted-foreground w-full max-w-md" />
              <Skeleton className="h-8 w-36 rounded-lg" />
            </Stack>
          </CardContent>
        </Card>
      ) : null}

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
