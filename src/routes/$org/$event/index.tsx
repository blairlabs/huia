import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Location01Icon } from "@hugeicons/core-free-icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { RichText } from "@/components/rich-text";
import { PublicEventBreadcrumb } from "@/components/public/public-breadcrumbs";
import { PublicEventSkeleton } from "@/components/public/skeletons";
import { cn } from "@/lib/utils";
import { usePublicEvent } from "@/lib/use-public-event";
import { formatEventDates, formatPrice } from "@/lib/format";
import { hasRichTextContent } from "@/lib/rich-text-content";
import { getAccentStyle } from "@/lib/org-accent";
import type { JSONContent } from "@tiptap/react";

export const Route = createFileRoute("/$org/$event/")({ component: PublicEvent });

function PublicEvent() {
  const { org, event } = Route.useParams();
  const data = usePublicEvent(org, event);

  if (data === undefined) return <PublicEventSkeleton />;
  if (data === null) throw notFound();

  const { event: ev, org: organisation } = data;

  return (
    <div className="min-h-svh" style={getAccentStyle(organisation)}>
      <Container as="header" size="5xl">
        <PublicEventBreadcrumb org={organisation} eventName={ev.name} />
      </Container>

      <Container as="main" size="5xl" className="py-0 pb-24">
        <Stack gap={6}>
          {ev.imageUrl ? (
            <div className="overflow-hidden rounded-2xl border bg-muted">
              <img src={ev.imageUrl} alt={ev.name} className="aspect-[16/9] w-full object-cover" />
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

          {!ev.registrationOpen ? (
            <Text variant="muted">Registration is currently closed.</Text>
          ) : null}

          {ev.registrationOpen || ev.contactEmail ? (
            <Row gap={3}>
              {ev.registrationOpen ? (
                <Link
                  to="/$org/$event/register"
                  params={{ org, event }}
                  className={cn(
                    buttonVariants({ size: "lg" }),
                    "bg-(--org-accent) text-(--org-accent-foreground) hover:bg-(--org-accent) hover:opacity-90",
                  )}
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

          {hasRichTextContent(ev.description) ? (
            <RichText content={ev.description as JSONContent} />
          ) : null}
        </Stack>
      </Container>
    </div>
  );
}
