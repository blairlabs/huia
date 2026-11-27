import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingsGroup } from "@/components/settings/settings-layout";
import { SettingsHeaderSkeleton } from "@/components/settings/settings-skeleton";
import { Row } from "@/components/layout";

function SectionSkeleton({
  titleClassName = "w-16",
  action = false,
  description = false,
  children,
}: {
  titleClassName?: string;
  action?: boolean;
  description?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <LineSkeleton className={`h-5 ${titleClassName}`} />
          {description ? <LineSkeleton className="h-4 w-48 max-w-full" /> : null}
        </div>
        {action ? <Skeleton className="h-7 w-24 rounded-lg" /> : null}
      </div>
      <SettingsGroup>{children}</SettingsGroup>
    </section>
  );
}

function CompactRowSkeleton() {
  return (
    <Row className="justify-between gap-3.5 px-4 py-3.5">
      <LineSkeleton className="h-4 w-24" />
      <Skeleton className="h-7 w-28 shrink-0 rounded-lg" />
    </Row>
  );
}

function FieldRowSkeleton({ description = false }: { description?: boolean }) {
  return (
    <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <LineSkeleton className="h-4 w-24" />
        {description ? <LineSkeleton className="h-4 w-40 max-w-full" /> : null}
      </div>
      <Skeleton className="h-7.5 w-full rounded-lg sm:h-7 sm:w-64" />
    </div>
  );
}

function CaptionedRowSkeleton() {
  return (
    <div className="flex items-start justify-between gap-3.5 px-4 py-3">
      <div className="flex flex-col gap-1.5">
        <LineSkeleton className="h-4 w-28" />
        <LineSkeleton className="h-4 w-56 max-w-full" />
      </div>
      <Skeleton className="h-7 w-16 shrink-0 rounded-lg" />
    </div>
  );
}

export function BadgesSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-0 py-2 max-w-none sm:px-2 sm:py-4">
      <SettingsHeaderSkeleton action={false} />
      <div className="grid items-start gap-10 lg:grid-cols-[1fr_22rem] lg:gap-8">
        <div className="flex min-w-0 flex-col gap-10">
          <SectionSkeleton titleClassName="w-16" description>
            <FieldRowSkeleton description />
            <FieldRowSkeleton description />
            <FieldRowSkeleton description />
            <FieldRowSkeleton description />
          </SectionSkeleton>
          <SectionSkeleton titleClassName="w-12" action>
            <CompactRowSkeleton />
            <CompactRowSkeleton />
            <CompactRowSkeleton />
          </SectionSkeleton>
          <SectionSkeleton titleClassName="w-20">
            <CaptionedRowSkeleton />
            <CaptionedRowSkeleton />
            <FieldRowSkeleton />
            <FieldRowSkeleton />
            <FieldRowSkeleton />
          </SectionSkeleton>
        </div>
        <div className="flex flex-col gap-10">
          <SectionSkeleton titleClassName="w-16">
            <div className="flex flex-col gap-4 p-4">
              <Skeleton className="h-8 w-full rounded-lg" />
              <Skeleton className="mx-auto aspect-[110/150] w-full max-w-sm rounded-lg" />
            </div>
          </SectionSkeleton>
          <SectionSkeleton titleClassName="w-12">
            <div className="flex flex-col gap-3 p-4">
              <Skeleton className="h-9 w-full rounded-lg" />
              <Skeleton className="h-9 w-full rounded-lg" />
            </div>
          </SectionSkeleton>
        </div>
      </div>
    </div>
  );
}
