import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Location01Icon } from "@hugeicons/core-free-icons";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { Brand } from "@/components/brand";
import { Container, Row, Stack } from "@/components/layout";
import { RichText } from "@/components/rich-text";
import { PublicPage } from "@/components/public/public-page";
import { PolicyLinks } from "@/components/public/policy-links";
import { Text } from "@/components/text";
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
import { hasRichTextContent, richTextToPlainText } from "@/lib/rich-text-content";

export const Route = createFileRoute("/")({ component: ClubPage });

type ClubPageData = NonNullable<FunctionReturnType<typeof api.organizations.getPublic>>;
type PublicEvent = ClubPageData["events"][number];

function EventCard({ event }: { event: PublicEvent }) {
  const plainText = richTextToPlainText(event.description);
  const excerpt = plainText.length > 140 ? `${plainText.slice(0, 140).trimEnd()}…` : plainText;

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
          {excerpt ? <p className="line-clamp-3 text-sm text-muted-foreground">{excerpt}</p> : null}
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

function ClubPageSkeleton() {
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

function ClubPage() {
  const data = useQuery(api.organizations.getPublic);

  if (data === undefined) return <ClubPageSkeleton />;
  if (data === null) throw notFound();

  return (
    <PublicPage org={data.org}>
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
                <Text variant="title">{data.org.name}</Text>
                {hasRichTextContent(data.org.publicDescription) ? (
                  <RichText content={data.org.publicDescription} />
                ) : null}
                <PolicyLinks org={data.org} className="text-muted-foreground" />
              </Stack>
              <Row className="justify-between">
                <Text variant="title">Events</Text>
                <span className="rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground">
                  {data.events.length} public
                </span>
              </Row>
            </Stack>

            {data.events.length > 0 ? (
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {data.events.map((event) => (
                  <EventCard key={event._id} event={event} />
                ))}
              </div>
            ) : (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>No public events yet</EmptyTitle>
                  <EmptyDescription>
                    Check back soon for upcoming events from {data.org.name}.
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
