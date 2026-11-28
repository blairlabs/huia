import { useEffect, useId, useState, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { copyText } from "@/lib/clipboard";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

export function CopyTextButton({
  value,
  subject,
  className,
}: {
  value: string;
  subject: "code" | "email address";
  className?: string;
}) {
  const triggerId = useId();
  const failureMessage = `Could not copy the ${subject}. Select it to copy manually.`;
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ copied: boolean; activation: number } | null>(null);

  useEffect(() => {
    if (!feedback) return;

    const timer = window.setTimeout(() => setFeedback(null), 2000);

    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function copy(event: MouseEvent<HTMLButtonElement>) {
    const selection = window.getSelection();

    if (
      event.detail > 0 &&
      selection &&
      !selection.isCollapsed &&
      selection.containsNode(event.currentTarget, true)
    )
      return;

    const activation = event.timeStamp;
    const copied = await copyText(value);

    if (!copied) toast.error(failureMessage);

    setFeedback({ copied, activation });
  }

  const feedbackLabel = feedback?.copied ? "Copied" : "Couldn't copy";
  const announcement = feedback?.copied ? `Copied ${value}` : failureMessage;

  return (
    <>
      <Tooltip
        open={open || feedback !== null}
        triggerId={triggerId}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);

          if (!nextOpen) setFeedback(null);
        }}
      >
        <TooltipTrigger
          id={triggerId}
          closeOnClick={false}
          render={
            <Button
              variant="link"
              size={null}
              aria-label={`Copy ${subject} ${value}`}
              className={cn(
                "w-fit rounded-sm border-0 text-sm font-normal select-text",
                subject === "code" ? "font-mono" : "text-muted-foreground hover:text-foreground",
                className,
              )}
              onClick={(event) => void copy(event)}
            />
          }
        >
          {value}
        </TooltipTrigger>
        <TooltipPopup className="text-center">
          {feedback ? feedbackLabel : "Click to copy"}
        </TooltipPopup>
      </Tooltip>
      <output aria-live="polite" className="sr-only">
        {feedback && <span key={feedback.activation}>{announcement}</span>}
      </output>
    </>
  );
}
