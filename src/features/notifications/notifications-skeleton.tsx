import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row } from "@/components/layout";
import { SettingsGroup } from "@/components/settings/settings-layout";

export function NotificationsSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-0 py-2 sm:px-2 sm:py-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <LineSkeleton className="h-6 w-32 tracking-tight" />
          <LineSkeleton className="h-5 w-72 max-w-full" />
        </div>
      </div>
      <section className="flex flex-col gap-3">
        <div className="flex items-end justify-between gap-4">
          <LineSkeleton className="w-24 text-sm font-medium" />
          <Skeleton className="h-8 w-36 rounded-lg" />
        </div>
        <SettingsGroup>
          {Array.from({ length: 3 }, (_, index) => (
            <Row key={`notification-${index}`} className="h-20 justify-between gap-4 px-4 py-3.5">
              <div className="flex flex-col gap-1.5">
                <LineSkeleton className="h-4 w-40" />
                <LineSkeleton className="h-4 w-56 max-w-full" />
              </div>
              <Skeleton className="h-7 w-16 shrink-0 rounded-lg" />
            </Row>
          ))}
        </SettingsGroup>
      </section>
    </div>
  );
}
