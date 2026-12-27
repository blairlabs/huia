import { useState } from "react";
import { Link, notFound } from "@tanstack/react-router";
import { useQueries, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { CalendarIcon, MapPinIcon } from "lucide-react";
import type { api } from "@/convex/_generated/api";
import { hasRichTextContent } from "@/shared/rich-text-plain-text";
import { Container, Row, Stack } from "@/components/layout";
import { IconText } from "@/components/icon-text";
import { RichTextRenderer } from "@/components/rich-text/rich-text-renderer";
import { PolicyFooter } from "@/components/public/policy-links";
import { OrganizationLinks } from "@/components/public/organization-links";
import { EntityAvatar } from "@/components/entity-avatar";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardPanel, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LineSkeleton } from "@/components/line-skeleton";
import { formatEventDates } from "@/lib/format";
import { formatTicketPrice } from "@/shared/money";
import { orgPageQuery, publicEventsQuery } from "@/features/organization/queries";
import { todayInTimeZone, zonedWallClockToInstant } from "@/shared/time-zone";
import { useLiveAfterHydration } from "@/hooks/use-live-after-hydration";
import { useToday } from "@/features/organization/use-today";
import { coverHeights } from "@/components/public/public-cover-styles";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";
import {
  EVENT_COVER_HEIGHT,
  EVENT_COVER_WIDTH,
  eventCoverPattern,
} from "@/features/organization/event-cover-pattern";

type PublicEventsPage = FunctionReturnType<typeof api.organizations.listPublicEvents>;

type PublicEvent = PublicEventsPage["page"][number];

type OrgPage = NonNullable<FunctionReturnType<typeof api.organizations.getPublicPage>>;

/** Data from the page's loader. `eventsNow` is the instant it passed to `publicEventsQuery`. */
type LoadedOrganizationPage = {
  readonly eventsNow: number;
  readonly page: OrgPage;
  readonly events: PublicEventsPage;
};

const EVENT_CARD_IMAGE_SIZES =
  "(min-width: 64rem) calc(58rem / 3), (min-width: 48rem) calc((100vw - 4.5rem) / 2), calc(100vw - 3rem)";

function EventCover({ event, accentColor }: { event: PublicEvent; accentColor: string | null }) {
  const pattern = eventCoverPattern(event._id, accentColor);
  const patternId = `event-cover-${event._id}`;

  return (
    <svg
      viewBox={`0 0 ${EVENT_COVER_WIDTH} ${EVENT_COVER_HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
      className="size-full"
    >
      <defs>
        <pattern
          id={patternId}
          width={pattern.tileWidth}
          height={pattern.tileHeight}
          patternUnits="userSpaceOnUse"
          patternTransform={`translate(${pattern.offsetX} ${pattern.offsetY})`}
        >
          <g transform={`scale(${pattern.scaleX} ${pattern.scaleY})`}>
            <path
              d={pattern.path}
              fill="none"
              stroke={pattern.stroke}
              strokeOpacity={pattern.strokeOpacity}
              strokeWidth={1.4}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        </pattern>
      </defs>
      <rect width={EVENT_COVER_WIDTH} height={EVENT_COVER_HEIGHT} fill={`url(#${patternId})`} />
    </svg>
  );
}

function EventCard({
  event,
  timeZone,
  accentColor,
}: {
  event: PublicEvent;
  timeZone: string;
  accentColor: string | null;
}) {
  return (
    <Card className="h-full overflow-hidden transition-shadow hover:shadow-md">
      <Link
        to="/events/$event"
        params={{ event: event.slug }}
        className="block"
        aria-hidden
        tabIndex={-1}
      >
        <div className="aspect-[16/9] bg-muted">
          {event.imageUrl ? (
            <img
              sizes={event.imageSrcSet ? EVENT_CARD_IMAGE_SIZES : undefined}
              srcSet={event.imageSrcSet ?? undefined}
              src={event.imageUrl}
              alt={event.name}
              className="size-full object-cover"
              loading="lazy"
            />
          ) : (
            <EventCover event={event} accentColor={accentColor} />
          )}
        </div>
      </Link>
      <CardHeader>
        <Row className="items-start justify-between gap-2">
          <CardTitle>
            <Link to="/events/$event" params={{ event: event.slug }}>
              {event.name}
            </Link>
          </CardTitle>
          {event.spotsRemaining === 0 ? <Badge variant="secondary">Full</Badge> : null}
        </Row>
      </CardHeader>
      <CardPanel>
        <Stack gap={3}>
          <Stack gap={2} className="text-sm text-muted-foreground">
            <IconText icon={<CalendarIcon />}>{formatEventDates(event, timeZone)}</IconText>
            {event.location ? <IconText icon={<MapPinIcon />}>{event.location}</IconText> : null}
          </Stack>
          {event.excerpt ? <Text className="line-clamp-3">{event.excerpt}</Text> : null}
        </Stack>
      </CardPanel>
      <CardFooter className="justify-between">
        <Text as="span">{formatTicketPrice(event.ticketPriceCents)}</Text>
        <Link to="/events/$event" params={{ event: event.slug }} className="text-sm font-medium">
          View event
        </Link>
      </CardFooter>
    </Card>
  );
}

const skeletonCards = ["first", "second", "third"] as const;

function EventCardsSkeleton() {
  return (
    <div className="delayed-reveal grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      {skeletonCards.map((key) => (
        <Card key={key}>
          <Skeleton className="aspect-[16/9] rounded-none" />
          <CardHeader>
            <LineSkeleton className="w-40 text-base font-medium" />
          </CardHeader>
          <CardPanel>
            <Stack gap={2}>
              <LineSkeleton className="w-36 text-sm" />
              <LineSkeleton className="w-28 text-sm" />
            </Stack>
          </CardPanel>
        </Card>
      ))}
    </div>
  );
}

function publicEventsStatus(lastPage: PublicEventsPage | undefined, loadingMore: boolean) {
  if (!lastPage) return "LoadingFirstPage" as const;

  if (loadingMore) return "LoadingMore" as const;

  return lastPage.isDone ? ("Exhausted" as const) : ("CanLoadMore" as const);
}

const NOON_MS = 12 * 60 * 60_000;

/**
 * Returns the `now` argument for the public Events query: the loader's `eventsNow` while it falls in
 * the Organisation's current day, so the first page reuses the server-rendered query, then noon of
 * each later day once local midnight passes.
 */
function usePublicEventsNow(timeZone: string, eventsNow: number) {
  const today = useToday(timeZone);

  return todayInTimeZone(timeZone, eventsNow) === today
    ? eventsNow
    : zonedWallClockToInstant(today + NOON_MS, timeZone);
}

function usePublicEventPages(now: number, loaded: PublicEventsPage) {
  const { data } = useQuery(publicEventsQuery(now, null));
  const firstPage = useLiveAfterHydration(data, loaded);

  const [more, setMore] = useState<{ now: number; cursors: string[] }>({
    now,
    cursors: [],
  });

  const cursors = more.now === now ? more.cursors : [];

  const extraPages = useQueries({
    queries: cursors.map((cursor) => publicEventsQuery(now, cursor)),
  });

  const pages: PublicEventsPage[] = firstPage ? [firstPage] : [];

  for (const result of extraPages) {
    if (result.data) pages.push(result.data);
  }

  const lastPage = pages.at(-1);
  const loadingMore = extraPages.some((result) => result.isPending);

  function loadMore() {
    if (!lastPage || loadingMore || lastPage.isDone) return;

    setMore({ now, cursors: [...cursors, lastPage.continueCursor] });
  }

  return {
    results: pages.flatMap((page) => page.page),
    status: publicEventsStatus(firstPage && lastPage, loadingMore),
    loadMore,
  };
}

function UpcomingEvents({
  events,
  orgName,
  timeZone,
  accentColor,
}: {
  events: ReturnType<typeof usePublicEventPages>;
  orgName: string;
  timeZone: string;
  accentColor: string | null;
}) {
  if (events.status === "LoadingFirstPage") return <EventCardsSkeleton />;

  if (events.results.length === 0) {
    return (
      <EmptyState
        bordered
        icon={CalendarIcon}
        title="No upcoming events yet"
        description={`Check back soon for upcoming events from ${orgName}.`}
      />
    );
  }

  return (
    <Stack gap={6}>
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {events.results.map((event) => (
          <EventCard key={event._id} event={event} timeZone={timeZone} accentColor={accentColor} />
        ))}
      </div>
      {events.status === "Exhausted" ? null : (
        <Button
          variant="outline"
          className="w-fit"
          disabled={events.status === "LoadingMore"}
          onClick={events.loadMore}
        >
          {events.status === "LoadingMore" ? "Loading…" : "Load more events"}
        </Button>
      )}
    </Stack>
  );
}

/**
 * Public Organisation page showing the Organisation's branding and links with its paginated upcoming
 * public Events, throwing `notFound()` when no Organisation exists. `loaded` is the data from the
 * route's loader.
 */
export function OrganizationPage({ loaded }: { loaded: LoadedOrganizationPage }) {
  const { data } = useSuspenseQuery(orgPageQuery);
  const page = useLiveAfterHydration(data, loaded.page);

  if (page === null) throw notFound();

  return <OrgPageContent page={page} loaded={loaded} />;
}

function OrgPageContent({ page, loaded }: { page: OrgPage; loaded: LoadedOrganizationPage }) {
  const now = usePublicEventsNow(page.org.timeZone, loaded.eventsNow);
  const events = usePublicEventPages(now, loaded.events);

  return (
    <>
      <div aria-hidden className={cn(coverHeights.organisation, "h-(--cover-height)")} />

      <Container as="main" size="5xl" className="relative flex-1 pt-0 pb-12">
        <Stack gap={8}>
          <Stack gap={3}>
            <div className="-mt-11 w-fit rounded-full bg-background ring-4 ring-background">
              <EntityAvatar
                seed={page.org._id}
                name={page.org.name}
                src={page.org.iconUrl}
                size={88}
              />
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Text variant="display">{page.org.name}</Text>
              <OrganizationLinks org={page.org} />
            </div>
            {hasRichTextContent(page.org.publicDescription) ? (
              <RichTextRenderer content={page.org.publicDescription} />
            ) : null}
          </Stack>

          <Stack gap={4}>
            <Text variant="heading">Upcoming events</Text>

            <UpcomingEvents
              events={events}
              orgName={page.org.name}
              timeZone={page.org.timeZone}
              accentColor={page.org.accentColor ?? null}
            />
          </Stack>
        </Stack>
      </Container>

      <PolicyFooter org={page.org} size="5xl" showEventFeed />
    </>
  );
}
