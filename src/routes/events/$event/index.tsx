import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Location01Icon } from "@hugeicons/core-free-icons";
import { WaitlistForm } from "@/components/forms/waitlist-form";
import { Button, buttonVariants } from "@/components/ui/button";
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

export const Route = createFileRoute("/events/$event/")({ component: PublicEvent });

function PublicEvent() {
  const { event } = Route.useParams();
  const data = usePublicEvent(event);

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
                        <Button
                          variant="outline"
                          size="lg"
                          nativeButton={false}
                          // Button merges its children ("Contact") into the rendered anchor.
                          // eslint-disable-next-line jsx-a11y/control-has-associated-label
                          render={<a href={`mailto:${ev.contactEmail}`} />}
                        >
                          Contact
                        </Button>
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
