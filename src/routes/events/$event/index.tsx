import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Location01Icon } from "@hugeicons/core-free-icons";
import { WaitlistForm } from "@/features/public-event/waitlist-form";
import { buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { RichTextRenderer } from "@/components/rich-text/rich-text-renderer";
import { EventMap } from "@/components/map/event-map";
import { PublicEventBreadcrumb } from "@/components/public/public-breadcrumbs";
import { PublicPage } from "@/components/public/public-page";
import { PolicyLinks } from "@/components/public/policy-links";
import { cn } from "@/lib/utils";
import { formatEventDates, formatPrice } from "@/lib/format";
import { isAcceptingRegistrations, isWaitlistStatus } from "@/shared/event-status";
import { hasRichTextContent } from "@/shared/rich-text-plain-text";
import { publicEventQuery, usePublicEvent } from "@/features/public-event/use-public-event";

export const Route = createFileRoute("/events/$event/")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.query({
      ...publicEventQuery(params.event),
      staleTime: "static",
    });

    if (data === null) throw notFound();
  },
  component: PublicEvent,
});

function PublicEvent() {
  const { event } = Route.useParams();
  const { publicEvent: data, isFull } = usePublicEvent(event);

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
              <Text variant="display">{ev.name}</Text>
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
              {acceptingRegistrations &&
              ev.spotsRemaining !== null &&
              ev.spotsRemaining > 0 &&
              !isFull ? (
                <Text variant="muted">
                  {ev.spotsRemaining === 1 ? "1 spot left" : `${ev.spotsRemaining} spots left`}
                </Text>
              ) : null}
            </Stack>

            {ev.latitude !== undefined && ev.longitude !== undefined ? (
              <EventMap
                latitude={ev.latitude}
                longitude={ev.longitude}
                label={ev.location ?? ev.name}
                accentColor={org.accentColor}
                className="mt-2"
              />
            ) : null}

            {waitlistOpen ? (
              <WaitlistForm event={event} confirmationText={ev.waitlistConfirmationText} />
            ) : null}

            {!waitlistOpen && !acceptingRegistrations ? (
              <Text variant="muted">Registration is currently closed.</Text>
            ) : null}

            {acceptingRegistrations || ev.contactEmail ? (
              <Row gap={3}>
                {acceptingRegistrations && !isFull ? (
                  <Link
                    to="/events/$event/register"
                    params={{ event: event }}
                    className={cn(buttonVariants({ size: "lg" }))}
                  >
                    Register
                  </Link>
                ) : null}
                {acceptingRegistrations && isFull ? (
                  <Text variant="muted">This event is full.</Text>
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
