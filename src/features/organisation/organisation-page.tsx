import { useState } from "react";
import { Link, notFound } from "@tanstack/react-router";
import { useQueries, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { CalendarIcon, MapPinIcon } from "lucide-react";
import type { api } from "@/convex/_generated/api";
import { hasRichTextContent } from "@/shared/rich-text-plain-text";
import { Container, Row, Stack } from "@/components/layout";
import { RichTextRenderer } from "@/components/rich-text/rich-text-renderer";
import { PublicPage } from "@/components/public/public-page";
import { PolicyLinks } from "@/components/public/policy-links";
import { SocialLinks } from "@/components/public/social-links";
import { EntityAvatar } from "@/components/entity-avatar";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardPanel, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LineSkeleton } from "@/components/line-skeleton";
import { formatEventDates } from "@/lib/format";
import { formatPrice } from "@/shared/money";
import { orgPageQuery, publicEventsQuery } from "@/features/organisation/queries";
import { useToday } from "@/features/organisation/use-today";
import { AuroraCover } from "@/features/organisation/aurora-cover";
import { EmptyState } from "@/components/empty-state";

type PublicEvent = FunctionReturnType<typeof api.organizations.listPublicEvents>["page"][number];

function EventCard({ event }: { event: PublicEvent }) {
  return (
    <Card className="h-full overflow-hidden transition-shadow hover:shadow-md">
      <Link to="/events/$event" params={{ event: event.slug }} className="block">
        <div className="aspect-[16/9] bg-muted">
          {event.imageUrl ? (
            <img
              src={event.imageUrl}
              alt={event.name}
              className="size-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className="flex size-full items-center justify-center text-sm text-muted-foreground">
              {event.name}
            </div>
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
      <CardPanel className="flex-1">
        <Stack gap={3}>
          <Stack gap={2} className="text-sm text-muted-foreground">
            <Row gap={2}>
              <CalendarIcon size={16} />
              <span>{formatEventDates(event)}</span>
            </Row>
            {event.location ? (
              <Row gap={2}>
                <MapPinIcon size={16} />
                <span>{event.location}</span>
              </Row>
            ) : null}
          </Stack>
          {event.excerpt ? <Text className="line-clamp-3">{event.excerpt}</Text> : null}
        </Stack>
      </CardPanel>
      <CardFooter className="justify-between">
        <Text as="span">
          {event.ticketPriceCents > 0 ? formatPrice(event.ticketPriceCents) : "Free"}
        </Text>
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
    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      {skeletonCards.map((key) => (
        <Card key={key} className="pt-0">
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

type PublicEventsPage = FunctionReturnType<typeof api.organizations.listPublicEvents>;

function usePublicEventPages(today: number) {
  const { data: firstPage } = useQuery(publicEventsQuery(today, null));

  const [more, setMore] = useState<{ today: number; cursors: string[] }>({
    today,
    cursors: [],
  });

  const cursors = more.today === today ? more.cursors : [];

  const extraPages = useQueries({
    queries: cursors.map((cursor) => publicEventsQuery(today, cursor)),
  });

  const pages: PublicEventsPage[] = firstPage ? [firstPage] : [];

  for (const result of extraPages) {
    if (result.data) pages.push(result.data);
  }

  const lastPage = pages[pages.length - 1];
  const loadingMore = extraPages.some((result) => result.isPending);

  function loadMore() {
    if (!lastPage || loadingMore || lastPage.isDone) return;

    setMore({ today, cursors: [...cursors, lastPage.continueCursor] });
  }

  return {
    results: pages.flatMap((page) => page.page),
    status: !firstPage
      ? ("LoadingFirstPage" as const)
      : loadingMore
        ? ("LoadingMore" as const)
        : lastPage.isDone
          ? ("Exhausted" as const)
          : ("CanLoadMore" as const),
    loadMore,
  };
}

export function OrganisationPage() {
  const { data: page } = useSuspenseQuery(orgPageQuery);

  if (page === null) throw notFound();

  return <OrgPageContent page={page} />;
}

function OrgPageContent({
  page,
}: {
  page: NonNullable<FunctionReturnType<typeof api.organizations.getPublicPage>>;
}) {
  const today = useToday(page.org.timeZone);
  const events = usePublicEventPages(today);
  const canLoadMore = events.status !== "Exhausted";

  return (
    <PublicPage org={page.org}>
      <div className="min-h-svh">
        <AuroraCover />

        <Container as="main" size="5xl" className="relative pt-0 pb-24">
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
                <SocialLinks org={page.org} />
              </div>
              {hasRichTextContent(page.org.publicDescription) ? (
                <RichTextRenderer content={page.org.publicDescription} />
              ) : null}
              <PolicyLinks org={page.org} className="text-muted-foreground" />
            </Stack>

            <Stack gap={4}>
              <Text variant="heading">Upcoming events</Text>

              {events.status === "LoadingFirstPage" ? (
                <EventCardsSkeleton />
              ) : events.results.length > 0 ? (
                <Stack gap={6}>
                  <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                    {events.results.map((event) => (
                      <EventCard key={event._id} event={event} />
                    ))}
                  </div>
                  {canLoadMore ? (
                    <Button
                      variant="outline"
                      className="w-fit"
                      disabled={events.status === "LoadingMore"}
                      onClick={events.loadMore}
                    >
                      {events.status === "LoadingMore" ? "Loading…" : "Load more events"}
                    </Button>
                  ) : null}
                </Stack>
              ) : (
                <EmptyState
                  bordered
                  icon={CalendarIcon}
                  title="No upcoming events yet"
                  description={`Check back soon for upcoming events from ${page.org.name}.`}
                />
              )}
            </Stack>
          </Stack>
        </Container>
      </div>
    </PublicPage>
  );
}
