import { useState } from "react";
import { useMutation } from "convex/react";
import { Link } from "@tanstack/react-router";
import { ChevronDownIcon, EyeIcon, GlobeIcon, SettingsIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { Row } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { toast } from "@/lib/toast";
import { DuplicateEventDialog } from "@/features/events/duplicate-event-dialog";
import { type PublishTarget, suggestedPublishTarget } from "@/features/events/event-status";
import type { EventDoc } from "@/lib/convex-queries";

const PUBLISH_COPY: Record<
  PublishTarget,
  { label: string; title: string; description: string; toast: string }
> = {
  open: {
    label: "Open registrations",
    title: "Open registrations?",
    description:
      "The event becomes publicly visible at its URL and starts accepting registrations. Its preview link stops working, so anyone you shared it with can no longer open it.",
    toast: "Event opened for registrations",
  },
  waitlist: {
    label: "Publish to the waitlist",
    title: "Publish to the waitlist?",
    description:
      "The event becomes publicly visible at its URL, and people can join its waitlist instead of registering. Its preview link stops working, so anyone you shared it with can no longer open it. You can open registrations later.",
    toast: "Event published to the waitlist",
  },
};

const PUBLISH_TARGETS: readonly PublishTarget[] = ["open", "waitlist"];

function PublishDraftMenu({ event }: { event: EventDoc }) {
  const setStatus = useMutation(api.events.lifecycle.setStatus);
  const [target, setTarget] = useState<PublishTarget>(() => suggestedPublishTarget(event));
  const [confirming, setConfirming] = useState(false);

  const suggested = suggestedPublishTarget(event);
  const orderedTargets = [suggested, ...PUBLISH_TARGETS.filter((value) => value !== suggested)];
  const copy = PUBLISH_COPY[target];

  function choose(next: PublishTarget) {
    setTarget(next);
    setConfirming(true);
  }

  return (
    <>
      <Menu>
        <MenuTrigger render={<Button type="button" />}>
          <GlobeIcon aria-hidden />
          Publish
          <ChevronDownIcon aria-hidden />
        </MenuTrigger>
        <MenuPopup align="end">
          {orderedTargets.map((value) => (
            <MenuItem key={value} onClick={() => choose(value)}>
              {PUBLISH_COPY[value].label}
              {value === suggested ? (
                <Badge variant="outline" className="ms-auto">
                  Suggested
                </Badge>
              ) : null}
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
      <ActionConfirmationDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={copy.title}
        description={copy.description}
        confirmLabel={copy.label}
        pendingLabel="Publishing…"
        errorLabel="Could not publish the event"
        onConfirm={async () => {
          await setStatus({ eventId: event._id, status: target });
          toast.success(copy.toast);
        }}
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
      {isAdmin && isDraft ? <PublishDraftMenu event={event} /> : null}
      {isAdmin && !isDraft ? (
        <Button
          variant="outline"
          render={
            <Link to="/dashboard/events/$event/settings/lifecycle" params={{ event: event._id }} />
          }
        >
          <SettingsIcon aria-hidden />
          Change status
        </Button>
      ) : null}
      {isAdmin ? <DuplicateEventDialog eventId={event._id} eventName={event.name} /> : null}
      {isDraft ? null : (
        <Button render={<Link to={publicUrl} target="_blank" rel="noreferrer" />}>
          <EyeIcon aria-hidden />
          View
        </Button>
      )}
    </Row>
  );
}
