import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { usePaginatedQuery } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Location01Icon } from "@hugeicons/core-free-icons";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { PUBLIC_EVENT_PAGE_SIZE } from "@/convex/lib/limits";
import { hasRichTextContent } from "@/convex/lib/richTextPlainText";
import { Brand } from "@/components/brand";
import { Container, Row, Stack } from "@/components/layout";
import { RichTextRenderer } from "@/components/rich-text-renderer";
import { PublicPage } from "@/components/public/public-page";
import { PolicyLinks } from "@/components/public/policy-links";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { formatEventDates, formatPrice } from "@/lib/format";
import { todayAsUtcMidnight, useToday } from "@/hooks/use-today";

const orgPageQuery = convexQuery(api.organizations.getPublicPage, {});

const publicEventsQuery = (today: number) =>
  convexQuery(api.organizations.listPublicEvents, {
    paginationOpts: { numItems: PUBLIC_EVENT_PAGE_SIZE, cursor: null },
    today,
  });

export const Route = createFileRoute("/")({
  loader: async ({ context }) => {
    const today = todayAsUtcMidnight();

    const [page] = await Promise.all([
      context.queryClient.query({ ...orgPageQuery, staleTime: "static" }),
      context.queryClient.query({ ...publicEventsQuery(today), staleTime: "static" }),
    ]);

    if (page === null) throw notFound();

    return { today };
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
        <CardTitle>
          <Link to="/events/$event" params={{ event: event.slug }}>
            {event.name}
          </Link>
        </CardTitle>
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

function OrgPage() {
  const { today: initialToday } = Route.useLoaderData();
  const today = useToday(initialToday);
  const { data: page } = useSuspenseQuery(orgPageQuery);
  const { data: firstPage } = useSuspenseQuery(publicEventsQuery(today));

  const events = usePaginatedQuery(
    api.organizations.listPublicEvents,
    { today },
    { initialNumItems: PUBLIC_EVENT_PAGE_SIZE },
  );

  if (page === null) throw notFound();

  // The loader fills the first page for the server render, then the paginated
  // query takes over so "Load more" can append pages.
  const showingFirstPage = events.status === "LoadingFirstPage";
  const results = showingFirstPage ? firstPage.page : events.results;

  const canLoadMore = showingFirstPage
    ? !firstPage.isDone
    : events.status === "CanLoadMore" || events.status === "LoadingMore";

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
              <Text variant="title">Upcoming events</Text>
            </Stack>

            {results.length > 0 ? (
              <Stack gap={6}>
                <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                  {results.map((event) => (
                    <EventCard key={event._id} event={event} />
                  ))}
                </div>
                {canLoadMore ? (
                  <Button
                    variant="outline"
                    className="w-fit"
                    disabled={events.status === "LoadingMore"}
                    onClick={() => events.loadMore(PUBLIC_EVENT_PAGE_SIZE)}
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
