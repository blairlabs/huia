import type { ReactNode } from "react";
import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingsGroup } from "@/components/settings/settings-layout";
import {
  SettingsHeaderSkeleton,
  SettingsSectionSkeleton,
} from "@/components/settings/settings-skeleton";

function RailSectionSkeleton({
  description = false,
  children,
}: {
  description?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <LineSkeleton className="text-sm font-medium w-20" />
        {description ? <LineSkeleton className="text-xs w-full" /> : null}
      </div>
      <SettingsGroup>
        <div className="flex flex-col gap-4 p-4">{children}</div>
      </SettingsGroup>
    </section>
  );
}

function LinesSectionSkeleton() {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-4">
        <LineSkeleton className="text-sm font-medium w-12" />
        <Skeleton className="h-7 w-24 rounded-lg" />
      </div>
      <SettingsGroup>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={`line-${i}`} className="py-2.5 pr-4 pl-2">
            <Skeleton className="h-8 w-full rounded-lg" />
          </div>
        ))}
      </SettingsGroup>
    </section>
  );
}

export function PrintablesSkeleton() {
  return (
    <div className="mx-auto flex w-full flex-col gap-10 px-0 py-2 sm:px-2 sm:py-4">
      <SettingsHeaderSkeleton />
      <div className="grid items-start gap-10 lg:grid-cols-[1fr_22rem] lg:gap-8">
        <div className="flex min-w-0 flex-col gap-10">
          <SettingsSectionSkeleton rows={4} />
          <LinesSectionSkeleton />
          <SettingsSectionSkeleton rows={3} />
        </div>
        <div className="flex flex-col gap-10">
          <RailSectionSkeleton>
            <Skeleton className="h-8 w-full rounded-lg" />
            <Skeleton className="mx-auto aspect-[110/150] w-full max-w-sm rounded-lg" />
          </RailSectionSkeleton>
          <RailSectionSkeleton description>
            <Skeleton className="h-8 w-full rounded-lg" />
            <Skeleton className="h-8 w-full rounded-lg" />
          </RailSectionSkeleton>
        </div>
      </div>
    </div>
  );
}
