import { useRef, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { notFound } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { TextLink } from "@/components/text-link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { EyeIcon } from "lucide-react";
import { RichTextRenderer } from "@/components/rich-text/rich-text-renderer";
import { EventMap } from "@/components/map/event-map";
import { OrganizationFollow } from "@/components/public/organization-links";
import { PublicBreadcrumb } from "@/components/public/public-breadcrumbs";
import { PublicCoverLayout } from "@/components/public/public-cover-layout";
import { PolicyLinks } from "@/components/public/policy-links";
import { hasRichTextContent } from "@/shared/rich-text-plain-text";
import { formatTicketPrice } from "@/shared/money";
import { formatEventDates } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RegistrationRail } from "@/features/public-event/registration-rail";
import {
  usePreviewEvent,
  usePublicEvent,
  type PublicEvent,
} from "@/features/public-event/use-public-event";
import type { PublicEventAvailability } from "@/features/public-event/public-event";

export function PublicEventPage({
  event,
  startRegistering = false,
}: {
  event: string;
  startRegistering?: boolean;
}) {
  const view = usePublicEvent(event);

  if (view === null) throw notFound();

  return (
    <PublicEventView
      eventSlug={event}
      data={view.publicEvent}
      availability={view.availability}
      initialRegistering={startRegistering}
    />
  );
}

export function PublicEventPreviewPage({ event, token }: { event: string; token: string }) {
  const view = usePreviewEvent(event, token);

  if (view === null) throw notFound();

  return (
    <PublicEventView
      eventSlug={event}
      data={view.publicEvent}
      availability={view.availability}
      initialRegistering={false}
    />
  );
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function PublicEventView({
  eventSlug,
  data,
  availability,
  initialRegistering,
}: {
  eventSlug: string;
  data: PublicEvent;
  availability: PublicEventAvailability;
  initialRegistering: boolean;
}) {
  const { event: ev, org } = data;
  const [registering, setRegistering] = useState(initialRegistering);
  const [instant, setInstant] = useState(true);
  const railRef = useRef<HTMLDivElement>(null);
  const [verifying, setVerifying] = useState(false);
  const canRegister = availability.kind === "accepting-available";

  const showForm =
    registering && (canRegister || (verifying && availability.kind === "accepting-full"));

  const registerRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  function openRegistration(event: MouseEvent<HTMLButtonElement>) {
    const skipAnimation = event.detail === 0;

    flushSync(() => {
      setInstant(skipAnimation);
      setRegistering(true);
    });
    formRef.current?.querySelector("input")?.focus({ preventScroll: true });

    const rail = railRef.current;

    if (!rail) return;

    const { top } = rail.getBoundingClientRect();

    if (top < 0 || top > window.innerHeight / 2) {
      rail.scrollIntoView({
        behavior: skipAnimation || prefersReducedMotion() ? "instant" : "smooth",
        block: "start",
      });
    }
  }

  function closeRegistration(event: MouseEvent<HTMLButtonElement>) {
    flushSync(() => {
      setInstant(event.detail === 0);
      setRegistering(false);
    });
    registerRef.current?.focus({ preventScroll: true });
  }

  return (
    <PublicCoverLayout
      breadcrumb={<PublicBreadcrumb org={org} event={{ name: ev.name, slug: eventSlug }} />}
    >
      <Container as="main" size="6xl" className="pt-6 pb-32 lg:pb-24">
        {availability.kind === "preview" ? <PreviewAlert /> : null}

        <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr]">
          <Stack gap={6} className="min-w-0 lg:col-start-1 lg:row-start-1">
            {ev.imageUrl ? (
              <div className="overflow-hidden rounded-2xl border bg-muted">
                <img src={ev.imageUrl} alt="" className="aspect-[16/9] w-full object-cover" />
              </div>
            ) : null}
            <Text variant="display" className="text-balance sm:text-4xl">
              {ev.name}
            </Text>
          </Stack>

          <div
            ref={railRef}
            data-instant={instant || undefined}
            className={cn(
              "group/registration scroll-mt-6 self-start lg:col-start-2 lg:row-span-2 lg:row-start-1",
              !showForm && "lg:sticky lg:top-6",
            )}
          >
            <RegistrationRail
              eventSlug={eventSlug}
              data={data}
              availability={availability}
              registering={showForm}
              onRegister={openRegistration}
              onBack={closeRegistration}
              onVerifyingChange={setVerifying}
              registerRef={registerRef}
              formRef={formRef}
            />
            <OrganizationFollow
              org={org}
              title="Organised by"
              className="mt-6 hidden px-1 lg:flex"
            />
          </div>

          <Stack gap={8} className="min-w-0 lg:col-start-1 lg:row-start-2">
            {hasRichTextContent(ev.description) ? (
              <div className="text-base/7 [&_h2]:mt-6 [&_p+p]:mt-3">
                <RichTextRenderer content={ev.description} />
              </div>
            ) : null}

            <EventLocation event={ev} accentColor={org.accentColor} />

            <EventContact event={ev} org={org} />

            <OrganizationFollow org={org} title="Organised by" className="px-1 lg:hidden" />
          </Stack>
        </div>
      </Container>

      {canRegister && !showForm ? (
        <MobileRegisterBar event={ev} org={org} onRegister={openRegistration} />
      ) : null}
    </PublicCoverLayout>
  );
}

type PublicEventDetails = PublicEvent["event"];

type PublicEventOrg = PublicEvent["org"];

function PreviewAlert() {
  return (
    <Alert variant="info" className="mb-6">
      <EyeIcon />
      <AlertTitle>Preview</AlertTitle>
      <AlertDescription>
        This is a draft. Registration is disabled and the page is not public.
      </AlertDescription>
    </Alert>
  );
}

function EventLocation({
  event,
  accentColor,
}: {
  event: PublicEventDetails;
  accentColor: PublicEventOrg["accentColor"];
}) {
  if (event.latitude === undefined || event.longitude === undefined) return null;

  return (
    <Stack gap={3}>
      <Text variant="heading">Location</Text>
      {event.location ? (
        <Text className="font-medium text-foreground">{event.location}</Text>
      ) : null}
      <EventMap
        latitude={event.latitude}
        longitude={event.longitude}
        label={event.location ?? event.name}
        accentColor={accentColor}
      />
    </Stack>
  );
}

function EventContact({ event, org }: { event: PublicEventDetails; org: PublicEventOrg }) {
  return (
    <Stack gap={2}>
      {event.contactEmail ? (
        <Text variant="muted">
          Questions? Email{" "}
          <TextLink
            underline="always"
            className="text-foreground"
            href={`mailto:${event.contactEmail}`}
          >
            {event.contactEmail}
          </TextLink>
        </Text>
      ) : null}
      <PolicyLinks org={org} className="text-muted-foreground" />
    </Stack>
  );
}

function MobileRegisterBar({
  event,
  org,
  onRegister,
}: {
  event: PublicEventDetails;
  org: PublicEventOrg;
  onRegister: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t bg-background/90 backdrop-blur lg:hidden">
      <Row className="mx-auto max-w-6xl justify-between gap-4 px-6 pt-3 pb-[calc(env(safe-area-inset-bottom)+--spacing(3))]">
        <Stack gap={0} className="min-w-0">
          <span className="font-semibold tabular-nums">
            {formatTicketPrice(event.ticketPriceCents)}
          </span>
          <Text variant="caption" className="truncate">
            {formatEventDates(event, org.timeZone)}
          </Text>
        </Stack>
        <Button size="lg" onClick={onRegister}>
          Register
        </Button>
      </Row>
    </div>
  );
}
