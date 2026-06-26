import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Location01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { RichText } from "@/components/rich-text";
import { Brand } from "@/components/brand";
import { EntityAvatar } from "@/components/entity-avatar";
import { PublicEventSkeleton } from "@/components/public/skeletons";
import { cn } from "@/lib/utils";
import { formatEventDates, formatPrice } from "@/lib/format";
import type { JSONContent } from "@tiptap/react";

export const Route = createFileRoute("/$org/$event/")({ component: PublicEvent });

function PublicEvent() {
  const { org, event } = Route.useParams();
  const data = useQuery(api.events.getPublic, {
    orgSlug: org,
    eventSlug: event,
  });

  const isLoading = data === undefined;
  const isNotFound = data === null;

  if (isLoading) return <PublicEventSkeleton />;
  if (isNotFound) throw notFound();

  const { event: ev, org: organisation } = data;

  return (
    <div className="min-h-svh">
      <Container as="header" size="3xl" className="flex items-center justify-between">
        <Brand to="/home" />
        <Row gap={2} className="items-center">
          <EntityAvatar
            seed={organisation._id}
            name={organisation.name}
            src={organisation.logoUrl}
            className="size-6"
          />
          <span className="text-sm text-muted-foreground">{organisation.name}</span>
        </Row>
      </Container>

      <Container as="main" size="3xl" className="py-0 pb-24">
        <Stack gap={6}>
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

          {!ev.registrationOpen ? (
            <Text variant="muted">Registration is currently closed.</Text>
          ) : null}

          {ev.registrationOpen || ev.contactEmail ? (
            <Row gap={3}>
              {ev.registrationOpen ? (
                <Link
                  to="/$org/$event/register"
                  params={{ org, event }}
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

          {ev.description ? <RichText content={ev.description as JSONContent} /> : null}
        </Stack>
      </Container>
    </div>
  );
}
