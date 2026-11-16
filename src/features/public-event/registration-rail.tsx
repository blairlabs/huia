import type { MouseEventHandler, Ref } from "react";
import { CalendarIcon, MapPinIcon } from "lucide-react";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Card, CardPanel } from "@/components/ui/card";
import { Meter, MeterIndicator, MeterTrack } from "@/components/ui/meter";
import { formatEventDates } from "@/lib/format";
import { formatTicketPrice } from "@/shared/money";
import { RegistrationForm } from "@/features/registration/registration-form";
import { WaitlistForm } from "@/features/public-event/waitlist-form";
import type { PublicEventAvailability } from "@/features/public-event/public-event";
import type { PublicEvent } from "@/features/public-event/use-public-event";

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

function RegistrationStatus({ title, description }: { title: string; description: string }) {
  return (
    <Stack gap={1} className="rounded-xl bg-muted px-4 py-3">
      <Text as="span" className="text-sm font-medium">
        {title}
      </Text>
      <Text variant="muted">{description}</Text>
    </Stack>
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
    case "accepting-available":
      return (
        <>
          <SpotsMeter event={event} />
          <Button ref={registerRef} size="lg" className="w-full" onClick={onRegister}>
            Register
          </Button>
        </>
      );
    case "preview":
      return (
        <Button size="lg" className="w-full" disabled>
          Register
        </Button>
      );
    case "accepting-full":
      return (
        <>
          <RegistrationStatus
            title="This event is full"
            description={`Every spot for ${event.name} has been taken.`}
          />
          <div className="border-t pt-6">
            <WaitlistForm
              event={eventSlug}
              emailTrigger="spot-opens"
              confirmationText={event.waitlistConfirmationText}
            />
          </div>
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
        <div className="border-t pt-6">
          <WaitlistForm
            event={eventSlug}
            emailTrigger="registration-opens"
            confirmationText={event.waitlistConfirmationText}
          />
        </div>
      );
  }
}

const revealClassName =
  "transition-opacity duration-150 ease-out starting:opacity-0 group-data-[instant]/registration:transition-none";

export function RegistrationRail({
  eventSlug,
  data,
  availability,
  registering,
  onRegister,
  onBack,
  onVerifyingChange,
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
  registerRef: Ref<HTMLButtonElement>;
  formRef: Ref<HTMLDivElement>;
}) {
  const { event } = data;

  return (
    <Card>
      <CardPanel>
        <div hidden={registering} className={revealClassName}>
          <Stack gap={6}>
            <Stack gap={1}>
              <Text variant="title" as="span" className="tabular-nums lg:text-3xl">
                {formatTicketPrice(event.ticketPriceCents)}
              </Text>
              {event.ticketPriceCents > 0 ? <Text variant="caption">per ticket</Text> : null}
            </Stack>

            <Stack gap={3} className="text-sm">
              <Row gap={3} className="items-start">
                <CalendarIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span>{formatEventDates(event)}</span>
              </Row>
              {event.location ? (
                <Row gap={3} className="items-start">
                  <MapPinIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span>{event.location}</span>
                </Row>
              ) : null}
            </Stack>

            <RailAction
              eventSlug={eventSlug}
              event={event}
              availability={availability}
              onRegister={onRegister}
              registerRef={registerRef}
            />
          </Stack>
        </div>

        {availability.kind === "accepting-available" || registering ? (
          <div ref={formRef} hidden={!registering} className={revealClassName}>
            <RegistrationForm
              event={event}
              fields={data.fields}
              onBack={onBack}
              onVerifyingChange={onVerifyingChange}
            />
          </div>
        ) : null}
      </CardPanel>
    </Card>
  );
}
