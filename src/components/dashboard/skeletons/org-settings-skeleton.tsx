import { LineSkeleton } from "@/components/line-skeleton";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { CardTitleSkeleton, FormFieldSkeleton, SettingsTabsHeaderSkeleton } from "./shared";

const tabs = ["General", "Payments", "Membership"];

export function OrgSettingsSkeleton({ showDanger = false }: { showDanger?: boolean }) {
  return (
    <Stack gap={6}>
      <SettingsTabsHeaderSkeleton tabs={tabs} />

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
              <LineSkeleton className="text-sm leading-none font-medium w-10" />
              <Row gap={4} className="items-center">
                <Skeleton className="h-16 w-36 shrink-0 rounded-lg" />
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
          </Stack>
        </CardContent>
        <CardFooter>
          <Skeleton className="h-8 w-28 rounded-lg" />
        </CardFooter>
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
