import { useId, useState } from "react";
import { formatCalendarDay } from "@/lib/format";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { RegistrationDay } from "@/features/overview/registration-series";

const WIDTH = 640;
const PAD_TOP = 28;

function smoothPath(points: ReadonlyArray<readonly [number, number]>): string {
  return points.reduce((path, [x, y], index) => {
    if (index === 0) return `M${x},${y}`;
    const [previousX, previousY] = points[index - 1];
    const midX = (previousX + x) / 2;

    return `${path} C${midX},${previousY} ${midX},${y} ${x},${y}`;
  }, "");
}

function registrationsLabel(count: number): string {
  return `${count} registration${count === 1 ? "" : "s"}`;
}

export function RegistrationsAreaChart({
  days,
  height = 168,
}: {
  days: ReadonlyArray<RegistrationDay>;
  height?: number;
}) {
  const gradientId = useId();
  const [hovered, setHovered] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((row) => row.count));
  const plotHeight = height - PAD_TOP;

  const points = days.map(
    (row, index) =>
      [
        (index / Math.max(1, days.length - 1)) * WIDTH,
        PAD_TOP + plotHeight - (row.count / max) * (plotHeight - 2),
      ] as const,
  );

  const line = smoothPath(points);

  const markerIndex = hovered;

  const marker =
    markerIndex === null ? null : { row: days[markerIndex], point: points[markerIndex] };

  const total = days.reduce((sum, row) => sum + row.count, 0);

  return (
    <div className="flex flex-col gap-2">
      <div className="sr-only">
        <Table>
          <TableCaption>
            Registrations per day: {registrationsLabel(total)} over {days.length} days
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Day</TableHead>
              <TableHead scope="col">Registrations</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {days.map((row) => (
              <TableRow key={row.day}>
                <TableHead scope="row">{formatCalendarDay(row.day)}</TableHead>
                <TableCell>{row.count}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div
        aria-hidden="true"
        className="relative"
        onPointerLeave={() => setHovered(null)}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const share = (event.clientX - rect.left) / rect.width;

          setHovered(Math.max(0, Math.min(days.length - 1, Math.round(share * (days.length - 1)))));
        }}
      >
        <svg
          viewBox={`0 0 ${WIDTH} ${height}`}
          preserveAspectRatio="none"
          className="block h-28 w-full overflow-visible text-foreground @2xl:h-42"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity={0.24} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={`${line} L${WIDTH},${height} L0,${height} Z`} fill={`url(#${gradientId})`} />
          <path
            d={line}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          {hovered === null ? null : (
            <line
              x1={points[hovered][0]}
              x2={points[hovered][0]}
              y1={PAD_TOP}
              y2={height}
              stroke="currentColor"
              strokeOpacity={0.35}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {marker ? (
          <>
            <span
              className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-hero bg-foreground"
              style={{
                left: `${(marker.point[0] / WIDTH) * 100}%`,
                top: `${(marker.point[1] / height) * 100}%`,
              }}
            />
            <span
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-md bg-popover/85 px-2 py-1 text-xs whitespace-nowrap text-popover-foreground tabular-nums ring-1 ring-border"
              style={{
                left: `clamp(4rem, ${(marker.point[0] / WIDTH) * 100}%, calc(100% - 4rem))`,
                top: `calc(${(marker.point[1] / height) * 100}% - 8px)`,
              }}
            >
              {registrationsLabel(marker.row.count)} · {formatCalendarDay(marker.row.day)}
            </span>
          </>
        ) : null}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>{days[0] ? formatCalendarDay(days[0].day) : null}</span>
        <span>Today</span>
      </div>
    </div>
  );
}
