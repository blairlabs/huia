import { LineSkeleton } from "@/components/line-skeleton";
import { ResponsiveLines } from "@/components/skeletons/skeleton-parts";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingsGroup } from "@/components/settings/settings-layout";
import { Row } from "@/components/layout";

export type SettingsRowKind =
  | "field"
  | "compact"
  | "block"
  | "textarea"
  | "captioned"
  | "editor"
  | "swatch";

const labelClassName = "h-4 w-28";
const descriptionClassName = "h-4 w-56 max-w-full";

function RowLabel({ description = false }: { description?: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <LineSkeleton className={labelClassName} />
      {description ? <LineSkeleton className={descriptionClassName} /> : null}
    </div>
  );
}

function SettingsRowSkeleton({
  kind = "field",
  description = false,
}: {
  kind?: SettingsRowKind;
  description?: boolean;
}) {
  if (kind === "editor") {
    return (
      <div className="flex flex-col gap-3 px-4 py-3.5">
        <RowLabel description={description} />
        <Skeleton className="h-[225px] w-full rounded-lg" />
      </div>
    );
  }

  if (kind === "textarea") {
    return (
      <div className="flex flex-col gap-3 px-4 py-3.5">
        <RowLabel description={description} />
        <Skeleton className="h-14 w-full rounded-lg" />
      </div>
    );
  }

  if (kind === "block") {
    return (
      <div className="flex flex-col gap-3 px-4 py-3.5">
        <RowLabel description={description} />
        <Skeleton className="h-8 w-full rounded-lg" />
      </div>
    );
  }

  if (kind === "swatch") {
    return (
      <div className="flex flex-col gap-3 px-4 py-3.5">
        <RowLabel description={description} />
        <Skeleton className="h-[145px] w-full rounded-lg" />
      </div>
    );
  }

  if (kind === "captioned") {
    return (
      <div className="flex items-start justify-between gap-3.5 px-4 py-3">
        <div className="flex flex-col gap-1.5">
          <LineSkeleton className={labelClassName} />
          <LineSkeleton className={descriptionClassName} />
        </div>
        <Skeleton className="h-7 w-16 shrink-0 rounded-lg" />
      </div>
    );
  }

  if (kind === "compact") {
    return (
      <Row className="justify-between gap-3.5 px-4 py-3.5">
        <RowLabel description={description} />
        <Skeleton className="h-7 w-24 shrink-0 rounded-lg" />
      </Row>
    );
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <RowLabel description={description} />
      <Skeleton className="h-7.5 w-full rounded-lg sm:h-7 sm:w-64" />
    </div>
  );
}

function rowKeys(rows: readonly SettingsRowKind[]): { key: string; kind: SettingsRowKind }[] {
  const seen = new Map<SettingsRowKind, number>();

  return rows.map((kind) => {
    const count = seen.get(kind) ?? 0;
    seen.set(kind, count + 1);

    return { key: `${kind}-${count}`, kind };
  });
}

export function SettingsSectionSkeleton({
  rows,
  titleClassName = "w-24",
  description = false,
  action = false,
}: {
  rows: readonly SettingsRowKind[];
  titleClassName?: string;
  description?: boolean;
  action?: boolean;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <LineSkeleton className={`h-5 ${titleClassName}`} />
          {description ? <LineSkeleton className="h-4 w-64 max-w-full" /> : null}
        </div>
        {action ? <Skeleton className="h-7 w-24 rounded-lg" /> : null}
      </div>
      <SettingsGroup>
        {rowKeys(rows).map(({ key, kind }) => (
          <SettingsRowSkeleton key={key} kind={kind} />
        ))}
      </SettingsGroup>
    </section>
  );
}

export function SettingsHeaderSkeleton({
  description = true,
  action = true,
  stackedAction = false,
}: {
  description?: boolean;
  action?: boolean;
  stackedAction?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <ResponsiveLines title base={1} sm={1} />
          {description ? <ResponsiveLines base={2} sm={1} /> : null}
        </div>
        {action && !stackedAction ? <Skeleton className="h-6 w-20 rounded-lg" /> : null}
      </div>
      {action && stackedAction ? <Skeleton className="h-6 w-20 self-start rounded-lg" /> : null}
    </div>
  );
}

const NO_DESCRIPTIONS: readonly boolean[] = [];

function sectionKey(rows: readonly SettingsRowKind[], sectionIndex: number): string {
  return `${sectionIndex}-${rows.join("-")}`;
}

export function SettingsPageSkeleton({
  sections,
  action = true,
  stackedAction = false,
  sectionDescriptions = NO_DESCRIPTIONS,
}: {
  sections: readonly (readonly SettingsRowKind[])[];
  action?: boolean;
  stackedAction?: boolean;
  sectionDescriptions?: readonly boolean[];
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-0 py-2 sm:px-2 sm:py-4">
      <SettingsHeaderSkeleton action={action} stackedAction={stackedAction} />
      {sections.map((rows, sectionIndex) => (
        <SettingsSectionSkeleton
          key={sectionKey(rows, sectionIndex)}
          rows={rows}
          description={sectionDescriptions[sectionIndex] ?? false}
        />
      ))}
    </div>
  );
}
