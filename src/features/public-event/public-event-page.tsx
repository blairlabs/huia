import { useRef, useState } from "react";
import type { MouseEvent } from "react";
import { flushSync } from "react-dom";
import { notFound } from "@tanstack/react-router";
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
import { PolicyFooter } from "@/components/public/policy-links";
import { hasRichTextContent } from "@/shared/rich-text-plain-text";
import { formatTicketPrice } from "@/shared/money";
import { formatEventDates } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RegisterButton, RegistrationRail } from "@/features/public-event/registration-rail";
import { usePreviewEvent, usePublicEvent } from "@/features/public-event/use-public-event";
import type { PublicEvent } from "@/features/public-event/use-public-event";
import type { PublicEventAvailability } from "@/features/public-event/public-event";
import { PublicEventBanner } from "@/features/public-event/public-event-banner";

/**
 * Renders the Public Event page at `/events/$event`. `loaded` is the Event from the route's loader.
 * `startRegistering` seeds the registration form's initial open state, and the form is shown when
 * availability permits registration.
 */
export function PublicEventPage({
  event,
  loaded,
  startRegistering = false,
}: {
  event: string;
  loaded: PublicEvent;
  startRegistering?: boolean;
}) {
  const view = usePublicEvent(event, loaded);

  if (view === null) throw notFound();

  return (
    <PublicEventView
      key={view.publicEvent.event._id}
      eventSlug={event}
      data={view.publicEvent}
      availability={view.availability}
      initialRegistering={startRegistering}
    />
  );
}

/** Renders a Draft Event's preview page, keeping its Registration disabled. `loaded` is the preview from the route's loader. */
export function PublicEventPreviewPage({
  event,
  token,
  loaded,
}: {
  event: string;
  token: string;
  loaded: PublicEvent;
}) {
  const view = usePreviewEvent(event, token, loaded);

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
  const canRegister = availability.kind === "open-available";

  const showForm = registering && (canRegister || (verifying && availability.kind === "open-full"));

  /** False while `isFull` still has to count the visitor's own Seat hold, so an Event that was full all along doesn't look newly filled. */
  const [formHadSeat, setFormHadSeat] = useState(false);

  if (showForm && !ev.isFull && !formHadSeat) setFormHadSeat(true);

  if (ev.status !== "open" && formHadSeat) setFormHadSeat(false);

  const filledWhileRegistering = registering && formHadSeat && availability.kind === "open-full";

  const registerRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const focusFormPending = useRef(false);

  /**
   * Focuses the form's first field. Without one, focuses the outline of a form still downloading, or
   * the button of a download error. Returns whether it found a field.
   */
  function focusFirstFormField(): boolean {
    const form = formRef.current;
    const field = form?.querySelector("input");

    const target = field ?? form?.querySelector<HTMLElement>("section, [role=alert] button");

    target?.focus({ preventScroll: true });

    return field !== undefined && field !== null;
  }

  function focusFormOnceShown() {
    if (focusFormPending.current) focusFormPending.current = !focusFirstFormField();
  }

  function openRegistration(event: MouseEvent<HTMLButtonElement>) {
    const skipAnimation = event.detail === 0;

    flushSync(() => {
      setInstant(skipAnimation);
      setRegistering(true);
    });
    focusFormPending.current = !focusFirstFormField();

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
    focusFormPending.current = false;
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
      <Container as="main" size="6xl" className="flex-1 pt-6 pb-12">
        {availability.kind === "preview" ? <PreviewAlert /> : null}

        <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr]">
          <Stack gap={6} className="min-w-0 lg:col-start-1 lg:row-start-1">
            <PublicEventBanner imageUrl={ev.imageUrl} imageSrcSet={ev.imageSrcSet} />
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
              filledWhileRegistering={filledWhileRegistering}
              onRegister={openRegistration}
              onBack={closeRegistration}
              onVerifyingChange={setVerifying}
              onFormShown={focusFormOnceShown}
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

            {ev.latitude !== undefined && ev.longitude !== undefined ? (
              <EventMap
                latitude={ev.latitude}
                longitude={ev.longitude}
                label={ev.location ?? ev.name}
                accentColor={org.accentColor}
              />
            ) : null}

            <EventContact event={ev} />

            <OrganizationFollow org={org} title="Organised by" className="px-1 lg:hidden" />
          </Stack>
        </div>
      </Container>

      <PolicyFooter org={org} size="6xl" />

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

function EventContact({ event }: { event: PublicEventDetails }) {
  if (!event.contactEmail) return null;

  return (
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
    <div className="sticky bottom-0 z-10 border-t bg-background/90 backdrop-blur lg:hidden">
      <Row className="mx-auto max-w-6xl justify-between gap-4 px-6 pt-3 pb-[calc(env(safe-area-inset-bottom)+--spacing(3))]">
        <Stack gap={0} className="min-w-0">
          <span className="font-semibold tabular-nums">
            {formatTicketPrice(event.ticketPriceCents)}
          </span>
          <Text variant="caption" className="truncate">
            {formatEventDates(event, org.timeZone)}
          </Text>
        </Stack>
        <RegisterButton onClick={onRegister} />
      </Row>
    </div>
  );
}
