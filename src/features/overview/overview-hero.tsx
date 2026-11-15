import { Link } from "@tanstack/react-router";
import { ScanLineIcon, UsersIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Meter, MeterIndicator, MeterTrack } from "@/components/ui/meter";
import { Row } from "@/components/layout";
import { Text } from "@/components/text";
import { DitherField } from "@/components/dither-field";
import { CreateEventDialog } from "@/features/events/create-event-dialog";
import { formatEventDates } from "@/lib/format";
import { spotsRemaining } from "@/shared/seats";
import { RegistrationsAreaChart } from "@/features/overview/registrations-area-chart";
import { TrendBadge } from "@/features/overview/trend-badge";
import { compareLastPeriods, type RegistrationDay } from "@/features/overview/registration-series";
import type { OverviewEvent } from "@/features/overview/overview-events";

const CHART_DAYS = 30;

function HeroFrame({ children }: { children: ReactNode }) {
  return (
    <section className="@container relative isolate overflow-hidden rounded-3xl bg-neutral-950 text-neutral-50 dark:ring-1 dark:ring-white/10">
      <DitherField
        className="-z-10 text-primary opacity-70"
        focusX={0.8}
        focusY={1}
        style={{
          maskImage: "radial-gradient(ellipse 85% 120% at 80% 100%, black 20%, transparent 75%)",
        }}
      />
      {children}
    </section>
  );
}

function CapacityMeter({ event }: { event: OverviewEvent }) {
  const remaining = spotsRemaining(event);

  if (remaining === null) {
    return (
      <span className="text-sm text-neutral-300 tabular-nums [text-box:trim-both_cap_alphabetic]">
        {event.registeredCount} registered
      </span>
    );
  }

  const filled = Math.min(100, ((event.capacity - remaining) / event.capacity) * 100);

  return (
    <Meter
      value={filled}
      aria-label={`${event.registeredCount} of ${event.capacity} registered`}
      className="w-full gap-2.5 @2xl:w-40"
    >
      <Row className="justify-between text-sm tabular-nums [text-box:trim-both_cap_alphabetic]">
        <span className="text-neutral-200">
          {remaining} {remaining === 1 ? "spot" : "spots"} left
        </span>
        <span className="text-neutral-400">
          {event.registeredCount}/{event.capacity}
        </span>
      </Row>
      <MeterTrack className="h-1 bg-white/15">
        <MeterIndicator className="bg-white" />
      </MeterTrack>
    </Meter>
  );
}

function NextUpStrip({ event }: { event: OverviewEvent }) {
  const params = { event: event._id };

  return (
    <Row className="flex-col items-stretch gap-5 @2xl:flex-row @2xl:items-center @2xl:gap-6 border-t border-white/10 bg-neutral-950/75 px-6 py-6 backdrop-blur-sm sm:px-8">
      <div className="flex min-w-0 flex-col gap-2.5 @2xl:flex-1">
        <Link
          to="/dashboard/events/$event"
          params={params}
          className="block overflow-x-clip rounded-sm font-medium text-ellipsis whitespace-nowrap outline-none [text-box:trim-both_cap_alphabetic] hover:underline focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-offset-4 focus-visible:ring-offset-neutral-950"
        >
          {event.name}
        </Link>
        <span className="block overflow-x-clip text-sm text-ellipsis whitespace-nowrap text-neutral-400 [text-box:trim-both_cap_alphabetic]">
          {formatEventDates(event)}
        </span>
      </div>
      <Row className="flex-col items-stretch gap-4 @2xl:flex-row @2xl:items-center @2xl:gap-6">
        <CapacityMeter event={event} />
        <Row className="[&>*]:flex-1 @2xl:[&>*]:flex-none">
          <Button
            size="sm"
            render={<Link to="/dashboard/events/$event/check-in" params={params} />}
          >
            <ScanLineIcon />
            Open check-in
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-neutral-50 hover:bg-white/10 data-pressed:bg-white/10"
            render={<Link to="/dashboard/events/$event/participants" params={params} />}
          >
            <UsersIcon />
            Participants
          </Button>
        </Row>
      </Row>
    </Row>
  );
}

export function OverviewHero({
  days,
  nextUp,
}: {
  days: ReadonlyArray<RegistrationDay>;
  nextUp: OverviewEvent | null;
}) {
  const comparison = compareLastPeriods(days, CHART_DAYS);
  const hasHistory = comparison.previous > 0;

  return (
    <HeroFrame>
      <div className="flex flex-col gap-6 p-6 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="flex flex-col gap-1">
            <span className="text-sm text-neutral-400">Registrations, last 30 days</span>
            <span className="text-5xl font-semibold tracking-tighter tabular-nums">
              {comparison.current}
            </span>
          </div>
          {hasHistory ? <TrendBadge comparison={comparison} period="30 days" /> : null}
        </div>
        <RegistrationsAreaChart days={days.slice(-CHART_DAYS)} />
      </div>
      {nextUp ? <NextUpStrip event={nextUp} /> : null}
    </HeroFrame>
  );
}

export function OverviewHeroEmpty() {
  return (
    <HeroFrame>
      <div className="flex min-h-72 flex-col items-start gap-4 p-6 sm:p-8">
        <div className="flex flex-col gap-1">
          <Text variant="title" as="h2">
            No events yet
          </Text>
          <p className="max-w-sm text-neutral-400">
            Create your first event. Its registrations will be charted here.
          </p>
        </div>
        <CreateEventDialog />
      </div>
    </HeroFrame>
  );
}
