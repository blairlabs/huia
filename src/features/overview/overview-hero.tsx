import { Link } from "@tanstack/react-router";
import { ChevronRightIcon, ScanLineIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Meter, MeterIndicator, MeterTrack } from "@/components/ui/meter";
import { Row } from "@/components/layout";
import { Text } from "@/components/text";
import { TextLink } from "@/components/text-link";
import { DitherField } from "@/components/dither-field";
import { CreateEventDialog } from "@/features/events/create-event-dialog";
import { formatEventDates } from "@/lib/format";
import { spotsRemaining } from "@/shared/seats";
import { RegistrationsAreaChart } from "@/features/overview/registrations-area-chart";
import { TrendBadge } from "@/features/overview/trend-badge";
import { compareLastPeriods } from "@/features/overview/registration-series";
import type { RegistrationDay } from "@/features/overview/registration-series";
import type { OverviewEvent } from "@/features/overview/overview-events";

const CHART_DAYS = 30;

function HeroFrame({ children }: { children: ReactNode }) {
  return (
    <section className="@container relative isolate overflow-hidden dark rounded-3xl bg-hero text-foreground dark:ring-1 dark:ring-border">
      <DitherField
        className="-z-10 text-primary opacity-70"
        focusX={0.8}
        focusY={1}
        style={{
          maskImage:
            "radial-gradient(ellipse 85% 120% at 80% 100%, black 20%, transparent 75%), linear-gradient(to top, transparent 11px, black 33px)",
          maskComposite: "intersect",
        }}
      />
      {children}
    </section>
  );
}

function ParticipantsCapacityLink({ event }: { event: OverviewEvent }) {
  const remaining = spotsRemaining(event);
  const spotsLabel = `${remaining} ${remaining === 1 ? "spot" : "spots"} left`;
  const registeredLabel = `${event.registeredCount} registered`;

  const capacityLabel =
    remaining === null
      ? registeredLabel
      : `${spotsLabel}, ${event.registeredCount} of ${event.capacity} registered`;

  return (
    <Button
      variant="ghost"
      className="h-auto min-h-11 justify-between gap-3 px-0 py-2.5 text-sm font-normal [&_svg]:mx-0 @2xl:px-3"
      aria-label={`View participants, ${capacityLabel}`}
      render={<Link to="/dashboard/events/$event/participants" params={{ event: event._id }} />}
    >
      {remaining === null ? (
        <span className="tabular-nums">{registeredLabel}</span>
      ) : (
        <Meter
          aria-hidden="true"
          value={Math.min(100, ((event.capacity - remaining) / event.capacity) * 100)}
          className="min-w-0 flex-1 gap-2 @2xl:w-auto @2xl:min-w-40 @2xl:flex-none"
        >
          <Row className="items-baseline justify-between gap-2 tabular-nums">
            <span className="whitespace-normal @2xl:whitespace-nowrap">{spotsLabel}</span>
            <span className="text-muted-foreground">
              {event.registeredCount}/{event.capacity}
            </span>
          </Row>
          <MeterTrack size="xs">
            <MeterIndicator className="bg-foreground" />
          </MeterTrack>
        </Meter>
      )}
      <ChevronRightIcon aria-hidden="true" className="text-muted-foreground" />
    </Button>
  );
}

function NextUpStrip({ event, timeZone }: { event: OverviewEvent; timeZone: string }) {
  const params = { event: event._id };

  return (
    <Row className="flex-col items-stretch gap-3 @2xl:flex-row @2xl:items-center @2xl:gap-6 border-t bg-hero/75 px-6 py-6 backdrop-blur-sm sm:px-8">
      <div className="flex min-w-0 flex-col gap-2.5 @2xl:flex-1">
        <TextLink
          render={<Link to="/dashboard/events/$event" params={params} />}
          className="line-clamp-2 py-1.5 -my-1.5 font-medium [text-box:trim-both_cap_alphabetic] @2xl:block @2xl:truncate focus-visible:ring-offset-4 focus-visible:ring-offset-hero"
        >
          {event.name}
        </TextLink>
        <Text
          variant="muted"
          as="span"
          className="line-clamp-2 py-1.5 -my-1.5 [text-box:trim-both_cap_alphabetic] @2xl:block @2xl:truncate"
        >
          {formatEventDates(event, timeZone)}
        </Text>
      </div>
      <Row className="flex-col items-stretch gap-2 @2xl:flex-row @2xl:items-center @2xl:gap-6">
        <ParticipantsCapacityLink event={event} />
        <Button size="sm" render={<Link to="/dashboard/events/$event/check-in" params={params} />}>
          <ScanLineIcon />
          Open check-in
        </Button>
      </Row>
    </Row>
  );
}

/** Renders the overview hero with the last 30 days of registrations and the next Event, if any. */
export function OverviewHero({
  days,
  nextUp,
  timeZone,
}: {
  days: ReadonlyArray<RegistrationDay>;
  nextUp: OverviewEvent | null;
  timeZone: string;
}) {
  const comparison = compareLastPeriods(days, CHART_DAYS);
  const hasHistory = comparison.previous > 0;

  return (
    <HeroFrame>
      <div className="flex flex-col gap-6 p-6 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="flex flex-col gap-1">
            <Text variant="muted" as="span">
              Registrations, last 30 days
            </Text>
            <span className="text-5xl font-semibold tracking-tighter tabular-nums">
              {comparison.current}
            </span>
          </div>
          {hasHistory ? <TrendBadge comparison={comparison} period="30 days" /> : null}
        </div>
        <RegistrationsAreaChart days={days.slice(-CHART_DAYS)} />
      </div>
      {nextUp ? <NextUpStrip event={nextUp} timeZone={timeZone} /> : null}
    </HeroFrame>
  );
}

/** Renders the overview hero for an organisation with no Events yet, prompting to create the first one. */
export function OverviewHeroEmpty() {
  return (
    <HeroFrame>
      <div className="flex min-h-72 flex-col items-start gap-4 p-6 sm:p-8">
        <div className="flex flex-col gap-1">
          <Text variant="title" as="h2">
            No events yet
          </Text>
          <p className="max-w-sm text-muted-foreground">Create your first event.</p>
        </div>
        <CreateEventDialog />
      </div>
    </HeroFrame>
  );
}
