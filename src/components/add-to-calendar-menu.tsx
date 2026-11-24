import { CalendarPlusIcon, ChevronDownIcon } from "lucide-react";
import { IconText } from "@/components/icon-text";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { downloadBlob } from "@/lib/download";
import { eventCalendarLinks, type EventCalendarLinks } from "@/shared/event-calendar-links";
import {
  buildEventIcs,
  eventCalendarDetails,
  ICS_CONTENT_TYPE,
  icsFilename,
  type CalendarEvent,
  type EventCalendarDetails,
} from "@/shared/event-ics";

const ROW_LABEL_INSET_PX = 16 + 12;

const MENU_ITEM_TEXT_INSET_PX = 1 + 4 + 8;

type AddToCalendarProps = {
  uid: string;
  event: CalendarEvent;
  timeZone: string;
  icsPath: string;
  linkPath: string | null;
};

function AddToCalendarItems({ uid, event, timeZone, icsPath, linkPath }: AddToCalendarProps) {
  function calendarDetails(path: string | null): EventCalendarDetails | null {
    return eventCalendarDetails({
      event,
      timeZone,
      description: path === null ? undefined : new URL(path, window.location.origin).href,
    });
  }

  function downloadIcs() {
    const details = calendarDetails(icsPath);

    if (details === null) return;

    downloadBlob(
      new Blob([buildEventIcs({ uid, ...details })], { type: ICS_CONTENT_TYPE }),
      icsFilename(event.name),
    );
  }

  function openCalendar(service: keyof EventCalendarLinks) {
    const details = calendarDetails(linkPath);

    if (details === null) return;

    window.open(eventCalendarLinks(details)[service], "_blank", "noopener,noreferrer");
  }

  return (
    <>
      <MenuItem onClick={downloadIcs}>Apple Calendar (.ics)</MenuItem>
      <MenuItem onClick={() => openCalendar("google")}>Google Calendar</MenuItem>
      <MenuItem onClick={() => openCalendar("outlook")}>Outlook</MenuItem>
    </>
  );
}

function AddToCalendarTrigger({
  variant,
  className,
}: {
  variant: "default" | "outline" | "row";
  className?: string;
}) {
  if (variant === "row") {
    return (
      <MenuTrigger
        nativeButton={false}
        render={<TextLink />}
        className={cn("cursor-pointer text-start font-medium", className)}
      >
        <IconText
          icon={<CalendarPlusIcon className="text-muted-foreground" aria-hidden />}
          className="gap-3"
        >
          Add to calendar
        </IconText>
      </MenuTrigger>
    );
  }

  return (
    <MenuTrigger
      render={<Button type="button" size="lg" variant={variant} className={className} />}
    >
      <CalendarPlusIcon aria-hidden />
      Add to calendar
      <ChevronDownIcon aria-hidden />
    </MenuTrigger>
  );
}

export function AddToCalendarMenu({
  variant = "default",
  className,
  ...props
}: AddToCalendarProps & {
  variant?: "default" | "outline" | "row";
  className?: string;
}) {
  if (props.event.startDate == null) return null;

  return (
    <Menu>
      <AddToCalendarTrigger variant={variant} className={className} />
      <MenuPopup
        align="start"
        alignOffset={variant === "row" ? ROW_LABEL_INSET_PX - MENU_ITEM_TEXT_INSET_PX : 0}
        className="min-w-(--anchor-width)"
      >
        <AddToCalendarItems {...props} />
      </MenuPopup>
    </Menu>
  );
}
