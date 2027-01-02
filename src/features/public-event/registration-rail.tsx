import { useEffect, useRef, useState } from "react";
import type { MouseEventHandler, Ref } from "react";
import { CalendarIcon, MapPinIcon } from "lucide-react";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { IconText } from "@/components/icon-text";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardPanel } from "@/components/ui/card";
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
import type { TypedPersonReader } from "@/features/registration/registration-form";
import type { WaitlistPerson } from "@/features/public-event/waitlist-form";
import { casesHandled } from "@/shared/defects";

/**
 * Renders the large Register button. Once it has hydrated, the Registration form starts downloading, so it
 * downloads after the page's own code rather than competing with it.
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
  useEffect(preloadRegistrationForm, []);

  return (
    <Button ref={ref} size="lg" className={className} onClick={onClick}>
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
  filledWhileRegistering,
  readTypedPerson,
  onRegister,
  registerRef,
}: {
  eventSlug: string;
  event: PublicEvent["event"];
  availability: PublicEventAvailability;
  filledWhileRegistering: boolean;
  readTypedPerson: () => WaitlistPerson | undefined;
  onRegister: MouseEventHandler<HTMLButtonElement>;
  registerRef: Ref<HTMLButtonElement>;
}) {
  switch (availability.kind) {
    case "open-available":
      return <RegisterButton ref={registerRef} className="w-full" onClick={onRegister} />;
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
            description={
              filledWhileRegistering
                ? "The last seat was just taken. You can join the waitlist instead."
                : `Every spot for ${event.name} has been taken.`
            }
          />
          <LazyWaitlistForm
            event={eventSlug}
            emailTrigger="spot-opens"
            readInitialPerson={filledWhileRegistering ? readTypedPerson : undefined}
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
 * and a closed form. `filledWhileRegistering` says the Event filled while the visitor had the form
 * open, so the Waitlist form explains that and starts with the name and email they typed.
 */
export function RegistrationRail({
  eventSlug,
  data,
  availability,
  registering,
  filledWhileRegistering,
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
  filledWhileRegistering: boolean;
  onRegister: MouseEventHandler<HTMLButtonElement>;
  onBack: MouseEventHandler<HTMLButtonElement>;
  onVerifyingChange: (verifying: boolean) => void;
  onFormShown: () => void;
  registerRef: Ref<HTMLButtonElement>;
  formRef: Ref<HTMLDivElement>;
}) {
  const { event, org } = data;
  const [opened, setOpened] = useState(registering);
  const typedPersonRef = useRef<TypedPersonReader>(null);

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
            filledWhileRegistering={filledWhileRegistering}
            readTypedPerson={() => typedPersonRef.current?.read()}
            onRegister={onRegister}
            registerRef={registerRef}
          />
        </Stack>

        {opened ? (
          <div ref={formRef} hidden={!registering} className={revealClassName}>
            <LazyRegistrationForm
              event={event}
              fields={data.fields}
              typedPersonRef={typedPersonRef}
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
