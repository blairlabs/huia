import { Result } from "effect";
import { CheckIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { IconText } from "@/components/icon-text";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { copyText } from "@/lib/clipboard";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

const maskedClass = "blur-[5px]";
const copyFailedLabel = "Couldn't copy";

type CopyFeedback = {
  copied: boolean;
  activation: number;
  pointerActivation: boolean;
  value: string;
};

/**
 * Inline button with tooltip feedback and screen-reader announcement that copies a code, email address, or phone number.
 * When `masked` is true (default `false`), blurs the value until clicked once to unblur; skips copying when dragging a selection.
 */
export function CopyTextButton({
  value,
  subject,
  className,
  masked = false,
}: {
  value: string;
  subject: "code" | "email address" | "phone number";
  className?: string;
  masked?: boolean;
}) {
  const triggerId = useId();
  const failureMessage = `Could not copy the ${subject}. Select it to copy manually.`;
  const [open, setOpen] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [feedback, setFeedback] = useState<CopyFeedback | null>(null);
  const pointerOrFocusInside = useRef(false);
  const openedByCopy = useRef(false);
  const blurred = masked && !revealed;

  async function copy(event: MouseEvent<HTMLButtonElement>) {
    if (blurred) {
      setRevealed(true);

      return;
    }

    const pointerActivation = event.detail > 0;
    const selection = window.getSelection();

    if (
      pointerActivation &&
      selection &&
      !selection.isCollapsed &&
      selection.containsNode(event.currentTarget, true)
    )
      return;

    const activation = event.timeStamp;
    const copied = Result.isSuccess(await copyText(value));

    if (!copied) toast.error(failureMessage);

    if (pointerOrFocusInside.current) {
      openedByCopy.current = true;
      setOpen(true);
    }

    setFeedback({ copied, activation, pointerActivation, value });
  }

  const showCopyCheck = feedback?.copied && feedback.pointerActivation;
  const feedbackLabel = feedback?.copied ? "Copied" : copyFailedLabel;
  const clickLabel = blurred ? "Click to unblur" : "Click to copy";
  const label = feedback ? feedbackLabel : clickLabel;
  const reservedLabel = masked ? "Click to unblur" : "Click to copy";
  const announcement = feedback?.copied ? `Copied ${feedback.value}` : failureMessage;

  return (
    <>
      <Tooltip
        open={open}
        triggerId={triggerId}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);

          if (!nextOpen) openedByCopy.current = false;

          if (nextOpen && !openedByCopy.current) setFeedback(null);
        }}
      >
        <TooltipTrigger
          id={triggerId}
          closeOnClick={false}
          render={
            <Button
              variant="link"
              size={null}
              aria-label={`${blurred ? "Reveal" : "Copy"} ${subject} ${value}`}
              className={cn(
                "w-fit rounded-sm border-0 text-sm font-normal select-text",
                subject === "code" ? "font-mono" : "text-muted-foreground hover:text-foreground",
                blurred && maskedClass,
                className,
              )}
              onClick={(event) => void copy(event)}
              onPointerEnter={() => {
                pointerOrFocusInside.current = true;
              }}
              onPointerLeave={() => {
                pointerOrFocusInside.current = false;
              }}
              onFocus={() => {
                pointerOrFocusInside.current = true;
              }}
              onBlur={() => {
                pointerOrFocusInside.current = false;
              }}
            />
          }
        >
          {value}
        </TooltipTrigger>
        <TooltipPopup className="text-center data-ending-style:scale-100 data-starting-style:scale-100">
          <IconText
            className="gap-1"
            iconSide="end"
            icon={
              <CheckIcon
                aria-hidden
                className={cn(
                  "size-3",
                  showCopyCheck
                    ? "opacity-100 transition-opacity duration-125 ease-out starting:opacity-0 motion-reduce:duration-80"
                    : "opacity-0",
                )}
              />
            }
          >
            <span className="grid">
              <span aria-hidden className="invisible col-start-1 row-start-1">
                {reservedLabel}
              </span>
              <span aria-hidden className="invisible col-start-1 row-start-1">
                {copyFailedLabel}
              </span>
              <span className="col-start-1 row-start-1">{label}</span>
            </span>
          </IconText>
        </TooltipPopup>
      </Tooltip>
      <output aria-live="polite" className="sr-only">
        {feedback && <span key={feedback.activation}>{announcement}</span>}
      </output>
    </>
  );
}
