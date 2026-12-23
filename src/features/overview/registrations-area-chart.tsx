import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { PointerEvent } from "react";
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
import {
  nearestDayIndex,
  pointToPixels,
  registrationsLabel,
  SCRUB_LAYER_CLASS,
  SCRUB_MOTION_CLASS,
  scrubTooltipText,
  scrubTransition,
  tooltipAnchorX,
} from "@/features/overview/registrations-scrub";

const WIDTH = 640;
const PAD_TOP = 28;

type ChartBox = { width: number; height: number; inset: number };

function smoothPath(points: ReadonlyArray<readonly [number, number]>): string {
  const [start, ...rest] = points;

  if (!start) return "";
  let path = `M${start[0]},${start[1]}`;
  let [previousX, previousY] = start;

  for (const [x, y] of rest) {
    const midX = (previousX + x) / 2;

    path += ` C${midX},${previousY} ${midX},${y} ${x},${y}`;
    [previousX, previousY] = [x, y];
  }

  return path;
}

function useChartBox() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<ChartBox>({ width: 0, height: 0, inset: 64 });

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    const observer = new ResizeObserver(() => {
      const fontSize = Number.parseFloat(getComputedStyle(element).fontSize);
      const next = element.getBoundingClientRect();
      const inset = (Number.isFinite(fontSize) ? fontSize : 16) * 4;

      setBox((current) =>
        current.width === next.width && current.height === next.height && current.inset === inset
          ? current
          : { width: next.width, height: next.height, inset },
      );
    });

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return [ref, box] as const;
}

function subscribeReducedMotion(onChange: () => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", onChange);

  return () => media.removeEventListener("change", onChange);
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/** Renders the registrations area chart with pointer scrubbing and an accessible table of daily counts. */
export function RegistrationsAreaChart({
  days,
  height = 168,
}: {
  days: ReadonlyArray<RegistrationDay>;
  height?: number;
}) {
  const gradientId = useId();
  const [chartRef, box] = useChartBox();
  const reduced = usePrefersReducedMotion();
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
  const markerPoint = hovered === null ? undefined : points[hovered];
  const markerRow = hovered === null ? undefined : days[hovered];

  const pixels =
    markerPoint === undefined || box.width === 0
      ? null
      : pointToPixels(markerPoint, { width: WIDTH, height }, box);

  const total = days.reduce((sum, row) => sum + row.count, 0);
  const motion = reduced ? scrubTransition(true) : undefined;

  function place(event: PointerEvent<HTMLDivElement>) {
    if (days.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();

    if (rect.width <= 0) return;

    setHovered(nearestDayIndex((event.clientX - rect.left) / rect.width, days.length));
  }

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
        ref={chartRef}
        aria-hidden="true"
        className="relative touch-pan-y touch-pinch-zoom select-none"
        onPointerLeave={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) return;
          setHovered(null);
        }}
        onPointerDown={(event) => {
          if (event.pointerType !== "mouse") event.currentTarget.setPointerCapture(event.pointerId);
          place(event);
        }}
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse" && event.buttons === 0) return;
          place(event);
        }}
        onPointerUp={(event) => {
          if (event.pointerType === "mouse") return;

          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);

            return;
          }

          setHovered(null);
        }}
        onPointerCancel={() => setHovered(null)}
        onLostPointerCapture={() => setHovered(null)}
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
        </svg>
        {pixels && markerRow ? (
          <>
            <span
              className={`pointer-events-none absolute bottom-0 left-0 w-px bg-foreground/35 ${SCRUB_LAYER_CLASS}`}
              style={{
                top: `${(PAD_TOP / height) * 100}%`,
                transform: `translate3d(${pixels.x - 0.5}px, 0, 0)`,
                transition: motion,
              }}
            />
            <span
              className={`pointer-events-none absolute top-0 left-0 size-2.5 rounded-full border-2 border-hero bg-foreground ${SCRUB_LAYER_CLASS}`}
              style={{
                transform: `translate3d(${pixels.x}px, ${pixels.y}px, 0) translate(-50%, -50%)`,
                transition: motion,
              }}
            />
            <span
              className={`pointer-events-none absolute top-0 left-0 rounded-md bg-popover/85 px-2 py-1 text-xs whitespace-nowrap text-popover-foreground tabular-nums ring-1 ring-border ${SCRUB_MOTION_CLASS}`}
              style={{
                transform: `translate3d(${tooltipAnchorX(pixels.x, box.width, box.inset)}px, ${pixels.y - 8}px, 0) translate(-50%, -100%)`,
                transition: motion,
              }}
            >
              {scrubTooltipText(markerRow.count, formatCalendarDay(markerRow.day))}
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
