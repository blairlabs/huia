import { Link, notFound } from "@tanstack/react-router";
import { WaitlistForm } from "@/features/public-event/waitlist-form";
import { EventSummary } from "@/features/public-event/event-summary";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { RichTextRenderer } from "@/components/rich-text/rich-text-renderer";
import { EventMap } from "@/components/map/event-map";
import { PublicEventBreadcrumb } from "@/components/public/public-breadcrumbs";
import { PublicPage } from "@/components/public/public-page";
import { PolicyLinks } from "@/components/public/policy-links";
import { hasRichTextContent } from "@/shared/rich-text-plain-text";
import {
  usePreviewEvent,
  usePublicEvent,
  type PublicEvent,
} from "@/features/public-event/use-public-event";
import type { PublicEventAvailability } from "@/features/public-event/public-event";

function mailtoHref(email: string): string {
  return `mailto:${email}`;
}

export function PublicEventPage({ event }: { event: string }) {
  const view = usePublicEvent(event);

  if (view === null) throw notFound();

  return (
    <PublicEventView eventSlug={event} data={view.publicEvent} availability={view.availability} />
  );
}

export function PublicEventPreviewPage({ event, token }: { event: string; token: string }) {
  const view = usePreviewEvent(event, token);

  if (view === null) throw notFound();

  return (
    <PublicEventView eventSlug={event} data={view.publicEvent} availability={view.availability} />
  );
}

function PublicEventView({
  eventSlug,
  data,
  availability,
}: {
  eventSlug: string;
  data: PublicEvent;
  availability: PublicEventAvailability;
}) {
  const { event: ev, org } = data;

  const accepting =
    availability.kind === "accepting-available" || availability.kind === "accepting-full";

  return (
    <PublicPage org={org}>
      <div className="min-h-svh">
        <Container as="header" size="5xl">
          <PublicEventBreadcrumb org={org} eventName={ev.name} />
        </Container>

        <Container as="main" size="5xl" className="py-0 pb-24">
          <Stack gap={6}>
            {availability.kind === "preview" ? (
              <Stack gap={1} className="rounded-xl border border-dashed px-4 py-3">
                <Text variant="subheading">Preview</Text>
                <Text variant="muted">
                  This is a Draft. Registration is disabled and the page is not public.
                </Text>
              </Stack>
            ) : null}

            {ev.imageUrl ? (
              <div className="overflow-hidden rounded-2xl border bg-muted">
                <img
                  src={ev.imageUrl}
                  alt={ev.name}
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
            ) : null}

            <EventSummary event={ev}>
              {availability.kind === "accepting-available" &&
              ev.spotsRemaining !== null &&
              ev.spotsRemaining > 0 ? (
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

            {availability.kind === "waitlist-open" ? (
              <WaitlistForm event={eventSlug} confirmationText={ev.waitlistConfirmationText} />
            ) : null}

            {availability.kind === "closed" ? (
              <Text variant="muted">Registration is currently closed.</Text>
            ) : null}

            {accepting || ev.contactEmail ? (
              <Row gap={3}>
                {availability.kind === "accepting-available" ? (
                  <Button
                    size="lg"
                    render={<Link to="/events/$event/register" params={{ event: eventSlug }} />}
                  >
                    Register
                  </Button>
                ) : null}
                {availability.kind === "accepting-full" ? (
                  <Text variant="muted">This event is full.</Text>
                ) : null}
                {ev.contactEmail ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="outline"
                          size="lg"
                          render={<Link to={mailtoHref(ev.contactEmail)} />}
                        >
                          Contact
                        </Button>
                      }
                    />
                    <TooltipPopup>{ev.contactEmail}</TooltipPopup>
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
