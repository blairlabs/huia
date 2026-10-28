import { Link, createFileRoute, isNotFound, notFound } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Location01Icon } from "@hugeicons/core-free-icons";
import { WaitlistForm } from "@/components/forms/waitlist-form";
import { buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { RichTextRenderer } from "@/components/rich-text-renderer";
import { PublicEventBreadcrumb } from "@/components/public/public-breadcrumbs";
import { PublicPage } from "@/components/public/public-page";
import { PolicyLinks } from "@/components/public/policy-links";
import { PublicEventSkeleton } from "@/components/public/skeletons";
import { cn } from "@/lib/utils";
import { usePublicEvent } from "@/lib/use-public-event";
import { formatEventDates, formatPrice } from "@/lib/format";
import { isAcceptingRegistrations, isWaitlistStatus } from "@/convex/lib/eventStatus";
import { hasRichTextContent } from "@/convex/lib/richTextPlainText";

export const Route = createFileRoute("/events/$event/")({
  loader: async ({ params }) => {
    // The client query renders the event on navigation; only the server render
    // needs the preload, and importing the server module here keeps it out of
    // the client bundle.
    if (!import.meta.env.SSR) return null;

    try {
      const { loadPublicEventPage } = await import("@/lib/public-page-data.server");
      const data = await loadPublicEventPage({ eventSlug: params.event });

      if (data === null) throw notFound();

      return data;
    } catch (error) {
      if (isNotFound(error)) throw error;
      // The client query renders the event either way; losing the preload only
      // costs the server-rendered description.
      console.error(`Failed to preload the public event ${params.event}`, error);

      return null;
    }
  },
  component: PublicEvent,
});

function PublicEvent() {
  const { event } = Route.useParams();
  const preloaded = Route.useLoaderData();
  const live = usePublicEvent(event);
  // A null preload means the loader had nothing to add (client navigation or a
  // failed fetch), not that the event is missing; only the live query decides.
  const data = live === undefined ? (preloaded ?? undefined) : live;

  if (data === undefined) return <PublicEventSkeleton />;

  if (data === null) throw notFound();

  const { event: ev, org } = data;
  const acceptingRegistrations = isAcceptingRegistrations(ev.status);
  const waitlistOpen = isWaitlistStatus(ev.status);

  return (
    <PublicPage org={org}>
      <div className="min-h-svh">
        <Container as="header" size="5xl">
          <PublicEventBreadcrumb org={org} eventName={ev.name} />
        </Container>

        <Container as="main" size="5xl" className="py-0 pb-24">
          <Stack gap={6}>
            {ev.imageUrl ? (
              <div className="overflow-hidden rounded-2xl border bg-muted">
                <img
                  src={ev.imageUrl}
                  alt={ev.name}
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
            ) : null}

            <Stack gap={2}>
              <Text variant="title" className="text-3xl">
                {ev.name}
              </Text>
              <Row gap={2} className="text-sm text-muted-foreground">
                <HugeiconsIcon icon={Calendar03Icon} size={16} />
                <span>{formatEventDates(ev.startDate, ev.endDate)}</span>
              </Row>
              {ev.location ? (
                <Row gap={2} className="text-sm text-muted-foreground">
                  <HugeiconsIcon icon={Location01Icon} size={16} />
                  <span>{ev.location}</span>
                </Row>
              ) : null}
              {ev.ticketPriceCents > 0 ? (
                <Text variant="muted">{formatPrice(ev.ticketPriceCents)} per ticket</Text>
              ) : null}
            </Stack>

            {waitlistOpen ? (
              <WaitlistForm event={event} confirmationText={ev.waitlistConfirmationText} />
            ) : null}

            {!waitlistOpen && !acceptingRegistrations ? (
              <Text variant="muted">Registration is currently closed.</Text>
            ) : null}

            {acceptingRegistrations || ev.contactEmail ? (
              <Row gap={3}>
                {acceptingRegistrations ? (
                  <Link
                    to="/events/$event/register"
                    params={{ event }}
                    className={cn(buttonVariants({ size: "lg" }))}
                  >
                    Register
                  </Link>
                ) : null}
                {ev.contactEmail ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <a
                          href={`mailto:${ev.contactEmail}`}
                          className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
                        >
                          Contact
                        </a>
                      }
                    />
                    <TooltipContent>{ev.contactEmail}</TooltipContent>
                  </Tooltip>
                ) : null}
              </Row>
            ) : null}

            {hasRichTextContent(ev.description) ? (
              <RichTextRenderer content={ev.description} />
            ) : null}

            <PolicyLinks org={org} className="text-muted-foreground" />
          </Stack>
        </Container>
      </div>
    </PublicPage>
  );
}
