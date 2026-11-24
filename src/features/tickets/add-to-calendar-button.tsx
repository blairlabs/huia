import { CalendarPlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadBlob } from "@/lib/download";
import {
  ICS_CONTENT_TYPE,
  icsFilename,
  ticketCalendarIcs,
  type TicketCalendarEvent,
} from "@/shared/event-ics";

export function AddToCalendarButton({
  accessToken,
  event,
  timeZone,
  variant = "default",
  className,
}: {
  accessToken: string;
  event: TicketCalendarEvent;
  timeZone: string;
  variant?: "default" | "outline";
  className?: string;
}) {
  if (event.startDate == null) return null;

  function handleClick() {
    const ics = ticketCalendarIcs({
      accessToken,
      ticketUrl: new URL(`/t/${accessToken}`, window.location.origin).href,
      event,
      timeZone,
    });

    if (ics === null) return;

    downloadBlob(new Blob([ics], { type: ICS_CONTENT_TYPE }), icsFilename(event.name));
  }

  return (
    <Button type="button" size="lg" variant={variant} className={className} onClick={handleClick}>
      <CalendarPlusIcon aria-hidden />
      Add to calendar
    </Button>
  );
}
