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

function EventActionsMenu({ event }: { event: EventDoc }) {
  const [duplicating, setDuplicating] = useState(false);

  const previewUrl =
    event.status === "draft" && event.previewToken
      ? eventPreviewUrl(event.slug, event.previewToken)
      : null;

  return (
    <>
      <Menu>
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

export function EventOverviewActions({
  event,
  publicUrl,
  isAdmin,
}: {
  event: EventDoc;
  publicUrl: string;
  isAdmin: boolean;
}) {
  const isDraft = event.status === "draft";

  if (isDraft && !isAdmin) return null;

  return (
    <Row gap={2} className="flex-wrap justify-end">
      {isDraft ? null : (
        <Button render={<Link to={publicUrl} target="_blank" rel="noreferrer" />}>
          <EyeIcon aria-hidden />
          View
        </Button>
      )}
      {isAdmin ? <EventActionsMenu event={event} /> : null}
      {isAdmin && isDraft ? <PublishEventDialog event={event} publicUrl={publicUrl} /> : null}
    </Row>
  );
}
