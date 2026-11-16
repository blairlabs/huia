import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingsGroup } from "@/components/settings/settings-layout";

function SettingsRowSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex flex-col gap-1.5">
        <LineSkeleton className="text-sm font-medium w-28" />
        <LineSkeleton className="text-xs w-56 max-w-full" />
      </div>
      <Skeleton className="h-7.5 w-full rounded-lg sm:h-7 sm:w-64" />
    </div>
  );
}

export function SettingsPageSkeleton({ sections }: { sections: readonly number[] }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-0 py-2 sm:px-2 sm:py-4">
      <div className="flex flex-col gap-1.5">
        <LineSkeleton className="text-xl font-semibold tracking-tight w-36" />
        <LineSkeleton className="text-sm w-72 max-w-full" />
      </div>
      {Array.from({ length: sections.length }, (_, sectionIndex) => (
        <section key={sectionIndex} className="flex flex-col gap-3">
          <LineSkeleton className="text-sm font-medium w-24" />
          <SettingsGroup>
            {Array.from({ length: sections[sectionIndex] ?? 0 }, (_row, rowIndex) => (
              <SettingsRowSkeleton key={rowIndex} />
            ))}
          </SettingsGroup>
        </section>
      ))}
    </div>
  );
}
