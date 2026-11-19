import { CalendarPlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EventSchedule } from "@/shared/event-schedule";
import { buildEventIcs, downloadIcs, icsFilename } from "@/features/tickets/ics";

type CalendarEvent = EventSchedule & { name: string; location?: string };

export function AddToCalendarButton({
  accessToken,
  event,
  timeZone,
  variant = "default",
  className,
}: {
  accessToken: string;
  event: CalendarEvent;
  timeZone: string;
  variant?: "default" | "outline";
  className?: string;
}) {
  const { startDate } = event;

  if (startDate == null) return null;

  function handleClick() {
    if (startDate == null) return;

    const ics = buildEventIcs({
      uid: `ticket-${accessToken}@huia.app`,
      title: event.name,
      schedule: { ...event, startDate },
      timeZone,
      location: event.location,
      description: new URL(`/t/${accessToken}`, window.location.origin).href,
    });

    downloadIcs(ics, icsFilename(event.name));
  }

  return (
    <Button type="button" size="lg" variant={variant} className={className} onClick={handleClick}>
      <CalendarPlusIcon aria-hidden />
      Add to calendar
    </Button>
  );
}
