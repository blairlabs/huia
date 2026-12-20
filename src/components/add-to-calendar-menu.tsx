import { useSyncExternalStore } from "react";
import { Result } from "effect";
import { CalendarPlusIcon, ChevronDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Menu, MenuItem, MenuLinkItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { resolveAbsoluteUrl } from "@/lib/absolute-url";
import { downloadBlob } from "@/lib/download";
import { eventCalendarLinks } from "@/shared/event-calendar-links";
import {
  buildEventIcs,
  eventCalendarDetails,
  ICS_CONTENT_TYPE,
  icsFilename,
} from "@/shared/event-ics";
import type { CalendarEvent, EventCalendarDetails } from "@/shared/event-ics";

const ROW_LABEL_INSET_REM = 1 + 0.75;

const MENU_ITEM_TEXT_INSET_REM = 0.25 + 0.5;

const MENU_POPUP_BORDER_PX = 1;

function rowLabelAlignOffset(): number {
  const remPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

  return (ROW_LABEL_INSET_REM - MENU_ITEM_TEXT_INSET_REM) * remPx - MENU_POPUP_BORDER_PX;
}

function subscribeToNothing(): () => void {
  return () => {};
}

function browserOrigin(): string {
  return window.location.origin;
}

function serverOrigin(): null {
  return null;
}

type AddToCalendarProps = {
  uid: string;
  event: CalendarEvent;
  timeZone: string;
  icsPath: string;
  linkPath: string | null;
};

function AddToCalendarItems({ uid, event, timeZone, icsPath, linkPath }: AddToCalendarProps) {
  const origin = useSyncExternalStore(subscribeToNothing, browserOrigin, serverOrigin);

  function calendarDetails(path: string | null): EventCalendarDetails | null {
    const link = path === null || origin === null ? undefined : resolveAbsoluteUrl(path, origin);

    return eventCalendarDetails({
      event,
      timeZone,
      description: link !== undefined && Result.isSuccess(link) ? link.success : undefined,
    });
  }

  const linkDetails = calendarDetails(linkPath);

  if (linkDetails === null) return null;

  const links = eventCalendarLinks(linkDetails);

  function downloadIcs() {
    const details = calendarDetails(icsPath);

    if (details === null) return;

    downloadBlob(
      new Blob([buildEventIcs({ uid, stampedAt: Date.now(), ...details })], {
        type: ICS_CONTENT_TYPE,
      }),
      icsFilename(event.name),
    );
  }

  return (
    <>
      <MenuItem onClick={downloadIcs}>Apple Calendar (.ics)</MenuItem>
      <MenuLinkItem href={links.google} target="_blank" rel="noopener noreferrer">
        Google Calendar
      </MenuLinkItem>
      <MenuLinkItem href={links.outlook} target="_blank" rel="noopener noreferrer">
        Outlook
      </MenuLinkItem>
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
        render={
          <Button
            type="button"
            variant="link"
            size="sm"
            className={cn("h-5 gap-3 border-0 px-0 text-sm sm:h-5 [&_svg]:mx-0", className)}
          />
        }
      >
        <CalendarPlusIcon className="size-4 text-muted-foreground opacity-100" aria-hidden />
        Add to calendar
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

/**
 * Dropdown menu for downloading an Event `.ics` file or opening Google Calendar or Outlook links.
 * Returns `null` when `event.startDate` is unset; `variant` defaults to `"default"`.
 */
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
    <Menu animated>
      <AddToCalendarTrigger variant={variant} className={className} />
      <MenuPopup
        align="start"
        alignOffset={variant === "row" ? rowLabelAlignOffset : 0}
        className="min-w-(--anchor-width)"
      >
        <AddToCalendarItems {...props} />
      </MenuPopup>
    </Menu>
  );
}
