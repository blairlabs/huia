import type { ReactNode } from "react";
import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingsGroup } from "@/components/settings/settings-layout";
import {
  SettingsHeaderSkeleton,
  SettingsSectionSkeleton,
} from "@/components/settings/settings-skeleton";

function RailSectionSkeleton({ children }: { children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <LineSkeleton className="text-sm font-medium w-20" />
      <SettingsGroup>
        <div className="flex flex-col gap-4 p-4">{children}</div>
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
          <SettingsSectionSkeleton rows={4} />
          <SettingsSectionSkeleton rows={3} />
        </div>
        <div className="flex flex-col gap-10">
          <RailSectionSkeleton>
            <Skeleton className="h-8 w-full rounded-lg" />
            <Skeleton className="mx-auto aspect-[110/150] w-full rounded-lg" />
          </RailSectionSkeleton>
          <RailSectionSkeleton>
            <Skeleton className="h-8 w-full rounded-lg" />
            <Skeleton className="h-8 w-full rounded-lg" />
          </RailSectionSkeleton>
        </div>
      </div>
    </div>
  );
}
