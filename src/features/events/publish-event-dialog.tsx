import { useState } from "react";
import { useMutation } from "convex/react";
import { GlobeIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Stack } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { IconText } from "@/components/icon-text";
import { Label } from "@/components/ui/label";
import { Radio, RadioGroup } from "@/components/ui/radio-group";
import { Text } from "@/components/text";
import { toast, toastError } from "@/lib/toast";
import {
  eventStatusLabel,
  publishDate,
  suggestedPublishTarget,
} from "@/features/events/event-status";
import type { PublishDate } from "@/features/events/event-status";
import type { EventDoc } from "@/lib/convex-queries";
import { deriveEventLifecycle, nextEventStatuses } from "@/shared/event-status";
import type { PublishTarget } from "@/shared/event-status";
import { todayInTimeZone } from "@/shared/time-zone";

const PUBLISH_TARGETS = nextEventStatuses("draft");

const PUBLISH_LABELS: Record<PublishTarget, string> = {
  open: "Open registrations",
  waitlist: "Publish to the waitlist",
};

const PUBLISH_TOASTS: Record<PublishTarget, string> = {
  open: "Event opened for registrations",
  waitlist: "Event published to the waitlist",
};

const PUBLISH_HINTS: Record<PublishDate, Record<PublishTarget, string>> = {
  upcoming: {
    open: "The date is set, so people can register straight away.",
    waitlist: "Collect a waitlist first, then open registrations later.",
  },
  past: {
    open: "Its date has passed, so update the date before people register.",
    waitlist: "Its date has passed, so collect a waitlist while you set a new date.",
  },
  unset: {
    open: "It would open with its date still to be announced.",
    waitlist: "Its date isn't set yet, so collect a waitlist first.",
  },
};

function publishConsequence(target: PublishTarget, publicUrl: string) {
  const previewWarning =
    "Its preview link stops working, because a preview link only exists while the event is a draft.";

  return (
    <>
      {target === "open"
        ? "Anyone can view the event and register."
        : "Anyone can view the event and join the waitlist instead of registering. You can open registrations later."}{" "}
      It appears at{" "}
      <span className="break-all rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">
        {publicUrl}
      </span>
      . {previewWarning}
    </>
  );
}

/** Dialog that publishes a Draft Event as Open or Waitlist (defaulting to the date-based suggestion), warns that the preview link stops working, and hides itself once the Event is public unless open to report a status change. */
export function PublishEventDialog({
  event,
  publicUrl,
  timeZone,
}: {
  event: EventDoc;
  publicUrl: string;
  timeZone: string;
}) {
  const setStatus = useMutation(api.events.lifecycle.setStatus);
  const date = publishDate(event, todayInTimeZone(timeZone));
  const suggested = suggestedPublishTarget(date);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<PublishTarget>(suggested);
  const [pending, setPending] = useState(false);
  const { isPublic } = deriveEventLifecycle(event.status);

  if (isPublic && !open) return null;

  const statusChanged = isPublic && !pending;
  const orderedTargets = [suggested, ...PUBLISH_TARGETS.filter((value) => value !== suggested)];

  async function publish() {
    if (isPublic || pending) return;

    setPending(true);

    try {
      await setStatus({ eventId: event._id, from: event.status, status: target });
      setOpen(false);
      toast.success(PUBLISH_TOASTS[target]);
    } catch (cause) {
      toastError(cause, "Could not publish the event. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);

        if (next) setTarget(suggested);
      }}
    >
      {isPublic ? null : (
        <DialogTrigger render={<Button />}>
          <GlobeIcon aria-hidden />
          Publish
        </DialogTrigger>
      )}
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Publish this event?</DialogTitle>
          <DialogDescription>
            {statusChanged
              ? `This event changed to ${eventStatusLabel(event.status)} while this was open, so there's nothing left to publish.`
              : "Publishing makes the event public. You can't return it to draft afterwards."}
          </DialogDescription>
        </DialogHeader>
        {statusChanged ? null : (
          <DialogPanel>
            <Stack gap={4}>
              <span id="publish-choice" className="font-medium text-sm">
                How should it open?
              </span>
              <RadioGroup
                aria-labelledby="publish-choice"
                value={target}
                onValueChange={(value) => {
                  const picked = PUBLISH_TARGETS.find((candidate) => candidate === value);

                  if (picked) setTarget(picked);
                }}
              >
                {orderedTargets.map((value) => (
                  <Label
                    key={value}
                    htmlFor={`publish-target-${value}`}
                    className="flex w-full cursor-pointer gap-3 rounded-lg border p-3 font-normal transition-colors has-[[data-checked]]:border-success-solid/40 has-[[data-checked]]:bg-success/6"
                  >
                    <IconText icon={<Radio id={`publish-target-${value}`} value={value} />}>
                      <span className="flex flex-col gap-1">
                        <span className="flex flex-wrap items-center gap-2 font-medium">
                          {PUBLISH_LABELS[value]}
                          {value === suggested ? <Badge variant="success">Suggested</Badge> : null}
                        </span>
                        <Text variant="muted" as="span">
                          {PUBLISH_HINTS[date][value]}
                        </Text>
                      </span>
                    </IconText>
                  </Label>
                ))}
              </RadioGroup>
              <Text variant="muted">{publishConsequence(target, publicUrl)}</Text>
            </Stack>
          </DialogPanel>
        )}
        <DialogFooter>
          <DialogClose disabled={pending} render={<Button variant="ghost" />}>
            {statusChanged ? "Close" : "Cancel"}
          </DialogClose>
          {statusChanged ? null : (
            <Button loading={pending} onClick={() => void publish()}>
              {PUBLISH_LABELS[target]}
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
