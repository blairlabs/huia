import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { CopyIcon, EllipsisIcon, EyeIcon, SettingsIcon } from "lucide-react";
import { Row } from "@/components/layout";
import { Button } from "@/components/ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuLinkItem,
  MenuPopup,
  MenuTrigger,
} from "@/components/ui/menu";
import { eventPreviewUrl } from "@/lib/event-urls";
import { DuplicateEventDialog } from "@/features/events/duplicate-event-dialog";
import { PublishEventDialog } from "@/features/events/publish-event-dialog";
import type { EventDoc } from "@/lib/convex-queries";
import { deriveEventLifecycle } from "@/shared/event-status";

function EventActionsMenu({ event }: { event: EventDoc }) {
  const [duplicating, setDuplicating] = useState(false);

  const previewUrl =
    deriveEventLifecycle(event.status).previewLinkAvailable && event.previewToken
      ? eventPreviewUrl(event.slug, event.previewToken)
      : null;

  return (
    <>
      <Menu animated>
        <MenuTrigger
          render={
            <Button variant="ghost" size="icon-sm" title="Actions" aria-label="Actions">
              <EllipsisIcon />
            </Button>
          }
        />
        <MenuPopup align="end" className="w-48">
          <MenuGroup>
            <MenuGroupLabel>Actions</MenuGroupLabel>
            {previewUrl ? (
              <MenuLinkItem render={<Link to={previewUrl} target="_blank" rel="noreferrer" />}>
                <EyeIcon />
                Open preview
              </MenuLinkItem>
            ) : null}
            <MenuLinkItem
              render={
                <Link
                  to="/dashboard/events/$event/settings/lifecycle"
                  params={{ event: event._id }}
                />
              }
            >
              <SettingsIcon />
              Change status
            </MenuLinkItem>
            <MenuItem onClick={() => setDuplicating(true)}>
              <CopyIcon />
              Duplicate event
            </MenuItem>
          </MenuGroup>
        </MenuPopup>
      </Menu>
      <DuplicateEventDialog
        eventId={event._id}
        eventName={event.name}
        open={duplicating}
        onOpenChange={setDuplicating}
      />
    </>
  );
}

/** Event overview actions: View for public Events, plus manage-only preview, status, duplicate, and publish controls; renders nothing for a non-public Event without manage access. */
export function EventOverviewActions({
  event,
  publicUrl,
  timeZone,
  canManageEvent,
}: {
  event: EventDoc;
  publicUrl: string;
  timeZone: string;
  canManageEvent: boolean;
}) {
  const { isPublic } = deriveEventLifecycle(event.status);

  if (!isPublic && !canManageEvent) return null;

  return (
    <Row gap={2} className="flex-wrap justify-end">
      {isPublic ? (
        <Button render={<Link to={publicUrl} target="_blank" rel="noreferrer" />}>
          <EyeIcon aria-hidden />
          View
        </Button>
      ) : null}
      {canManageEvent ? <EventActionsMenu event={event} /> : null}
      {canManageEvent ? (
        <PublishEventDialog event={event} publicUrl={publicUrl} timeZone={timeZone} />
      ) : null}
    </Row>
  );
}
