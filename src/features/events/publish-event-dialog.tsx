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
import { type PublishTarget, suggestedPublishTarget } from "@/features/events/event-status";
import type { EventDoc } from "@/lib/convex-queries";

const PUBLISH_TARGETS: readonly PublishTarget[] = ["open", "waitlist"];

const PUBLISH_LABELS: Record<PublishTarget, string> = {
  open: "Open registrations",
  waitlist: "Publish to the waitlist",
};

function isPublishTarget(value: unknown): value is PublishTarget {
  return value === "open" || value === "waitlist";
}

const PUBLISH_TOASTS: Record<PublishTarget, string> = {
  open: "Event opened for registrations",
  waitlist: "Event published to the waitlist",
};

function publishHints(event: EventDoc): Record<PublishTarget, string> {
  const hasStartDate = event.startDate !== undefined;

  return {
    open: hasStartDate
      ? "The date is set, so people can register straight away."
      : "It would go live with the date still to be announced.",
    waitlist: hasStartDate
      ? "Collect a waitlist first, then open registrations later."
      : "Its date isn't set yet, so collect a waitlist first.",
  };
}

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

export function PublishEventDialog({ event, publicUrl }: { event: EventDoc; publicUrl: string }) {
  const setStatus = useMutation(api.events.lifecycle.setStatus);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<PublishTarget>(() => suggestedPublishTarget(event));
  const [pending, setPending] = useState(false);

  const suggested = suggestedPublishTarget(event);
  const orderedTargets = [suggested, ...PUBLISH_TARGETS.filter((value) => value !== suggested)];
  const hints = publishHints(event);

  async function publish() {
    setPending(true);

    try {
      await setStatus({ eventId: event._id, status: target });
      setOpen(false);
      toast.success(PUBLISH_TOASTS[target]);
    } catch (err) {
      toastError(err, "Could not publish the event");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);

        if (next) setTarget(suggestedPublishTarget(event));
      }}
    >
      <DialogTrigger render={<Button variant="success" />}>
        <GlobeIcon aria-hidden />
        Publish
      </DialogTrigger>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Publish this event?</DialogTitle>
          <DialogDescription>
            Publishing makes the event public. You can't return it to draft afterwards.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Stack gap={4}>
            <span id="publish-choice" className="font-medium text-sm">
              How should it open?
            </span>
            <RadioGroup
              aria-labelledby="publish-choice"
              value={target}
              onValueChange={(value) => {
                if (isPublishTarget(value)) setTarget(value);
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
                        {hints[value]}
                      </Text>
                    </span>
                  </IconText>
                </Label>
              ))}
            </RadioGroup>
            <Text variant="muted">{publishConsequence(target, publicUrl)}</Text>
          </Stack>
        </DialogPanel>
        <DialogFooter>
          <DialogClose disabled={pending} render={<Button variant="ghost" />}>
            Cancel
          </DialogClose>
          <Button variant="success" loading={pending} onClick={() => void publish()}>
            {PUBLISH_LABELS[target]}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
