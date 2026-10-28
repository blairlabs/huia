import { useState } from "react";
import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { useQueries, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Location01Icon } from "@hugeicons/core-free-icons";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { PUBLIC_EVENT_PAGE_SIZE } from "@/convex/lib/limits";
import { hasRichTextContent } from "@/convex/lib/richTextPlainText";
import { todayInTimeZone } from "@/convex/lib/timeZone";
import { Brand } from "@/components/brand";
import { Container, Row, Stack } from "@/components/layout";
import { RichTextRenderer } from "@/components/rich-text-renderer";
import { PublicPage } from "@/components/public/public-page";
import { PolicyLinks } from "@/components/public/policy-links";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { LineSkeleton } from "@/components/line-skeleton";
import { formatEventDates, formatPrice } from "@/lib/format";
import { useToday } from "@/hooks/use-today";

const orgPageQuery = convexQuery(api.organizations.getPublicPage, {});

const publicEventsQuery = (today: number, cursor: string | null) =>
  convexQuery(api.organizations.listPublicEvents, {
    paginationOpts: { numItems: PUBLIC_EVENT_PAGE_SIZE, cursor },
    today,
  });

export const Route = createFileRoute("/")({
  loader: async ({ context }) => {
    const page = await context.queryClient.query({ ...orgPageQuery, staleTime: "static" });

    if (page === null) throw notFound();

    // The server and the visitor both read "today" from the Organisation's
    // zone, so the first page is the same one the client renders and can be
    // part of the server HTML.
    const today = todayInTimeZone(page.org.timeZone);

    await context.queryClient.query({
      ...publicEventsQuery(today, null),
      staleTime: "static",
    });
  },
  component: OrgPage,
});

type PublicEvent = FunctionReturnType<typeof api.organizations.listPublicEvents>["page"][number];

function EventCard({ event }: { event: PublicEvent }) {
  return (
    <Card className="h-full pt-0 transition-shadow hover:shadow-md">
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
      <CardContent className="flex-1">
        <Stack gap={3}>
          <Stack gap={2} className="text-sm text-muted-foreground">
            <Row gap={2}>
              <HugeiconsIcon icon={Calendar03Icon} size={16} />
              <span>{formatEventDates(event.startDate, event.endDate)}</span>
            </Row>
            {event.location ? (
              <Row gap={2}>
                <HugeiconsIcon icon={Location01Icon} size={16} />
                <span>{event.location}</span>
              </Row>
            ) : null}
          </Stack>
          {event.excerpt ? (
            <p className="line-clamp-3 text-sm text-muted-foreground">{event.excerpt}</p>
          ) : null}
        </Stack>
      </CardContent>
      <CardFooter className="justify-between">
        <span className="text-sm text-muted-foreground">
          {event.ticketPriceCents > 0 ? formatPrice(event.ticketPriceCents) : "Free"}
        </span>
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
          <CardContent>
            <Stack gap={2}>
              <LineSkeleton className="w-36 text-sm" />
              <LineSkeleton className="w-28 text-sm" />
            </Stack>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

type PublicEventsPage = FunctionReturnType<typeof api.organizations.listPublicEvents>;

/**
 * The loader supplies the first page in the server HTML. Later pages follow the
 * cursors it returns, so the list keeps the same live query behaviour without
 * Convex's client-only paginated hook.
 */
function usePublicEventPages(today: number) {
  // No placeholder data here: a cursor belongs to the query arguments that
  // returned it, so the previous day's page must not seed this day's list.
  const { data: firstPage } = useQuery(publicEventsQuery(today, null));

  const [more, setMore] = useState<{ today: number; cursors: string[] }>({
    today,
    cursors: [],
  });

  // A new day changes which Events qualify, so the previous day's cursors no
  // longer describe this list.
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

function OrgPage() {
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
        <Container as="header" size="5xl" className="flex items-center justify-between">
          <Brand to="/" />
          <Link to="/login" className="text-sm font-medium underline underline-offset-4">
            Sign in
          </Link>
        </Container>

        <Container as="main" size="5xl" className="py-0 pb-24">
          <Stack gap={4}>
            <Stack gap={4}>
              <Stack gap={3}>
                <Text variant="title">{page.org.name}</Text>
                {hasRichTextContent(page.org.publicDescription) ? (
                  <RichTextRenderer content={page.org.publicDescription} />
                ) : null}
                <PolicyLinks org={page.org} className="text-muted-foreground" />
              </Stack>
              <Text variant="heading">Upcoming events</Text>
            </Stack>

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
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>No upcoming events yet</EmptyTitle>
                  <EmptyDescription>
                    Check back soon for upcoming events from {page.org.name}.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent />
              </Empty>
            )}
          </Stack>
        </Container>
      </div>
    </PublicPage>
  );
}
