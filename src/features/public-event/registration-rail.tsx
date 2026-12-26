import { useEffect, useState } from "react";
import type { MouseEventHandler, Ref } from "react";
import { CalendarIcon, MapPinIcon } from "lucide-react";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { IconText } from "@/components/icon-text";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardPanel } from "@/components/ui/card";
import { Meter, MeterIndicator, MeterTrack } from "@/components/ui/meter";
import { formatEventDates } from "@/lib/format";
import { formatTicketPrice } from "@/shared/money";
import { eventCalendarUid } from "@/shared/event-ics";
import { AddToCalendarMenu } from "@/components/add-to-calendar-menu";
import {
  LazyRegistrationForm,
  LazyWaitlistForm,
} from "@/features/public-event/lazy-registration-forms";
import { preloadRegistrationForm } from "@/features/public-event/registration-form-loaders";
import type { PublicEventAvailability } from "@/features/public-event/public-event";
import type { PublicEvent } from "@/features/public-event/use-public-event";
import { casesHandled } from "@/shared/defects";
import { whenIdle } from "@/lib/when-idle";

function spotsLeftLabel(spots: number): string {
  return spots === 1 ? "1 spot left" : `${spots} spots left`;
}

function SpotsMeter({ event }: { event: PublicEvent["event"] }) {
  if (event.spotsRemaining === null || event.capacity <= 0) return null;

  const taken = Math.max(0, event.capacity - event.spotsRemaining);

  return (
    <Meter
      value={taken}
      max={event.capacity}
      aria-label="Spots taken"
      getAriaValueText={() => `${taken} of ${event.capacity} spots taken`}
    >
      <Row className="justify-between text-sm">
        <span className="font-medium">{spotsLeftLabel(event.spotsRemaining)}</span>
        <span className="text-muted-foreground tabular-nums">
          {taken}/{event.capacity}
        </span>
      </Row>
      <MeterTrack size="sm">
        <MeterIndicator />
      </MeterTrack>
    </Meter>
  );
}

/**
 * Large Register button. While it is shown, the Registration form downloads when the browser is
 * idle, or sooner on hover or focus, so pressing it shows the form at once.
 */
export function RegisterButton({
  ref,
  className,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>;
  className?: string;
  onClick: MouseEventHandler<HTMLButtonElement>;
}) {
  useEffect(() => whenIdle(preloadRegistrationForm, 2000), []);

  return (
    <Button
      ref={ref}
      size="lg"
      className={className}
      onClick={onClick}
      onPointerEnter={preloadRegistrationForm}
      onFocus={preloadRegistrationForm}
    >
      Register
    </Button>
  );
}

function RegistrationStatus({ title, description }: { title: string; description: string }) {
  return (
    <Alert>
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{description}</AlertDescription>
    </Alert>
  );
}

function RailAction({
  eventSlug,
  event,
  availability,
  onRegister,
  registerRef,
}: {
  eventSlug: string;
  event: PublicEvent["event"];
  availability: PublicEventAvailability;
  onRegister: MouseEventHandler<HTMLButtonElement>;
  registerRef: Ref<HTMLButtonElement>;
}) {
  switch (availability.kind) {
    case "open-available":
      return (
        <>
          <SpotsMeter event={event} />
          <RegisterButton ref={registerRef} className="w-full" onClick={onRegister} />
        </>
      );
    case "preview":
      return (
        <Button size="lg" className="w-full" disabled>
          Register
        </Button>
      );
    case "open-full":
      return (
        <>
          <RegistrationStatus
            title="This event is full"
            description={`Every spot for ${event.name} has been taken.`}
          />
          <LazyWaitlistForm
            event={eventSlug}
            emailTrigger="spot-opens"
            confirmationText={event.waitlistConfirmationText}
          />
        </>
      );
    case "closed":
      return (
        <RegistrationStatus
          title="Registration is closed"
          description={`${event.name} isn't taking new registrations.`}
        />
      );
    case "waitlist-open":
      return (
        <LazyWaitlistForm
          event={eventSlug}
          emailTrigger="registration-opens"
          confirmationText={event.waitlistConfirmationText}
        />
      );
    default:
      return casesHandled(availability);
  }
}

const revealClassName =
  "transition-opacity duration-150 ease-out starting:opacity-0 group-data-[instant]/registration:transition-none";

/**
 * Renders the Public Event registration rail with price, dates, calendar actions, and the register,
 * waitlist, closed, or preview action for the availability. While `registering`, shows the form
 * instead of price and availability actions; calendar actions require a dated, non-preview Event
 * and a closed form.
 */
export function RegistrationRail({
  eventSlug,
  data,
  availability,
  registering,
  onRegister,
  onBack,
  onVerifyingChange,
  onFormShown,
  registerRef,
  formRef,
}: {
  eventSlug: string;
  data: PublicEvent;
  availability: PublicEventAvailability;
  registering: boolean;
  onRegister: MouseEventHandler<HTMLButtonElement>;
  onBack: MouseEventHandler<HTMLButtonElement>;
  onVerifyingChange: (verifying: boolean) => void;
  onFormShown: () => void;
  registerRef: Ref<HTMLButtonElement>;
  formRef: Ref<HTMLDivElement>;
}) {
  const { event, org } = data;
  const [opened, setOpened] = useState(registering);

  if (registering && !opened) setOpened(true);

  return (
    <Card>
      <CardPanel className="flex flex-col gap-6">
        <Stack gap={1} hidden={registering} className={revealClassName}>
          <Text variant="title" as="span" className="tabular-nums lg:text-3xl">
            {formatTicketPrice(event.ticketPriceCents)}
          </Text>
          {event.ticketPriceCents > 0 ? <Text variant="caption">per ticket</Text> : null}
        </Stack>

        <Stack gap={3} className="text-sm">
          <IconText icon={<CalendarIcon className="text-muted-foreground" />} className="gap-3">
            {formatEventDates(event, org.timeZone)}
          </IconText>
          {event.location ? (
            <IconText icon={<MapPinIcon className="text-muted-foreground" />} className="gap-3">
              {event.location}
            </IconText>
          ) : null}
          {!registering && availability.kind !== "preview" ? (
            <AddToCalendarMenu
              uid={eventCalendarUid(event._id)}
              icsPath={`/events/${eventSlug}`}
              linkPath={`/events/${eventSlug}`}
              event={event}
              timeZone={org.timeZone}
              variant="row"
              className="self-start"
            />
          ) : null}
        </Stack>

        <Stack gap={6} hidden={registering} className={revealClassName}>
          <RailAction
            eventSlug={eventSlug}
            event={event}
            availability={availability}
            onRegister={onRegister}
            registerRef={registerRef}
          />
        </Stack>

        {opened ? (
          <div ref={formRef} hidden={!registering} className={revealClassName}>
            <LazyRegistrationForm
              event={event}
              fields={data.fields}
              onBack={onBack}
              onVerifyingChange={onVerifyingChange}
              onShown={onFormShown}
            />
          </div>
        ) : null}
      </CardPanel>
    </Card>
  );
}
