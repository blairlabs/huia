import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

function SettingsRowSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:px-6">
      <div className="flex flex-col gap-1.5">
        <LineSkeleton className="text-sm font-medium w-28" />
        <LineSkeleton className="text-xs w-56 max-w-full" />
      </div>
      <Skeleton className="h-9 w-full rounded-lg sm:h-8 sm:w-72" />
    </div>
  );
}

export function SettingsPageSkeleton({ sections }: { sections: readonly number[] }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 pb-12">
      <div className="flex flex-col gap-1">
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-36" />
        <LineSkeleton className="text-sm w-72 max-w-full" />
      </div>
      {Array.from({ length: sections.length }, (_, sectionIndex) => (
        <section key={sectionIndex} className="flex flex-col gap-3">
          <LineSkeleton className="text-sm font-medium w-24" />
          <div className="flex flex-col divide-y rounded-2xl border bg-card">
            {Array.from({ length: sections[sectionIndex] ?? 0 }, (_row, rowIndex) => (
              <SettingsRowSkeleton key={rowIndex} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
