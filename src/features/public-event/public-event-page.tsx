import { Link, notFound } from "@tanstack/react-router";
import { WaitlistForm } from "@/features/public-event/waitlist-form";
import { EventSummary } from "@/features/public-event/event-summary";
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
import { isAcceptingRegistrations, isWaitlistStatus } from "@/shared/event-status";
import { hasRichTextContent } from "@/shared/rich-text-plain-text";
import { usePublicEvent } from "@/features/public-event/use-public-event";

export function PublicEventPage({ event }: { event: string }) {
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

            <EventSummary event={ev} org={org}>
              {acceptingRegistrations &&
              ev.spotsRemaining !== null &&
              ev.spotsRemaining > 0 &&
              !isFull ? (
                <Text variant="muted">
                  {ev.spotsRemaining === 1 ? "1 spot left" : `${ev.spotsRemaining} spots left`}
                </Text>
              ) : null}
            </EventSummary>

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

            <PolicyLinks org={org} className="text-muted-foreground" showRefundPolicy={false} />
          </Stack>
        </Container>
      </div>
    </PublicPage>
  );
}
