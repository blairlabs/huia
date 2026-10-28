import { Link, createFileRoute, isNotFound, notFound } from "@tanstack/react-router";
import { usePaginatedQuery, useQuery } from "convex/react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { LineSkeleton } from "@/components/line-skeleton";
import { formatEventDates, formatPrice } from "@/lib/format";
import { todayAsUtcMidnight, useToday } from "@/hooks/use-today";

export const Route = createFileRoute("/")({
  loader: async () => {
    // The client query renders the page on navigation; only the server render
    // needs the preload, and importing the server module here keeps it out of
    // the client bundle.
    if (!import.meta.env.SSR) return null;

    try {
      const { loadPublicEventsPage, loadPublicOrgPage } =
        await import("@/lib/public-page-data.server");

      const [page, events] = await Promise.all([
        loadPublicOrgPage(),
        loadPublicEventsPage({ today: todayAsUtcMidnight() }),
      ]);

      if (page === null) throw notFound();

      return { page, events };
    } catch (error) {
      if (isNotFound(error)) throw error;
      // The client query renders the page either way; losing the preload only
      // costs the server-rendered description.
      console.error("Failed to preload the public organisation page", error);

      return null;
    }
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

const skeletonCards = ["first", "second", "third"] as const;

function OrgPageSkeleton() {
  return (
    <div className="min-h-svh">
      <Container as="header" size="5xl">
        <Row gap={2} className="items-center">
          <Skeleton className="size-5 shrink-0 rounded-full" />
          <LineSkeleton className="w-24 text-sm" />
        </Row>
      </Container>
      <Container as="main" size="5xl" className="py-0 pb-24">
        <Stack gap={4}>
          <Row className="justify-between">
            <LineSkeleton className="w-20 text-2xl font-semibold tracking-tight" />
            <Skeleton className="h-7 w-24 rounded-full" />
          </Row>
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
        </Stack>
      </Container>
    </div>
  );
}

function OrgPage() {
  const preloaded = Route.useLoaderData();
  const livePage = useQuery(api.organizations.getPublicPage);
  const page = livePage === undefined ? preloaded?.page : livePage;
  const today = useToday();

  const events = usePaginatedQuery(
    api.organizations.listPublicEvents,
    { today },
    { initialNumItems: PUBLIC_EVENT_PAGE_SIZE },
  );

  // The preloaded first page keeps the list in the server HTML and covers the
  // client query until it has loaded; after that the live pages take over.
  const firstPage = preloaded?.events ?? undefined;

  if (page === undefined) return <OrgPageSkeleton />;

  if (page === null) throw notFound();

  if (events.status === "LoadingFirstPage" && !firstPage) return <OrgPageSkeleton />;

  const showingPreloaded = events.status === "LoadingFirstPage" && firstPage !== undefined;
  const results = showingPreloaded ? firstPage.page : events.results;

  const canLoadMore = showingPreloaded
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
