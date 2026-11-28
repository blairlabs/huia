import { useEffect, useId, useState, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { copyText } from "@/lib/clipboard";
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
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ copied: boolean; activation: number } | null>(null);

  useEffect(() => {
    if (!feedback) return;

    const timer = window.setTimeout(() => setFeedback(null), feedback.copied ? 2000 : 6000);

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

    setFeedback({ copied, activation });
  }

  const copyFailed = feedback?.copied === false;
  const failureMessage = `Could not copy the ${subject}. Select it to copy manually.`;
  let announcement = "";
  let popupLabel = "Click to copy";

  if (feedback) {
    announcement = feedback.copied ? `Copied ${value}` : failureMessage;
    popupLabel = feedback.copied ? "Copied" : "Click to copy";
  }

  return (
    <>
      <Tooltip
        open={open || feedback !== null}
        triggerId={triggerId}
        onOpenChange={(nextOpen, details) => {
          setOpen(nextOpen);

          if (nextOpen || details.reason === "trigger-hover") return;

          setFeedback((previous) => (previous?.copied === false ? previous : null));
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
        <TooltipPopup className={cn("text-center", copyFailed ? "w-56" : "w-24")}>
          {copyFailed ? failureMessage : popupLabel}
        </TooltipPopup>
      </Tooltip>
      <output aria-live="polite" className="sr-only">
        {feedback && <span key={feedback.activation}>{announcement}</span>}
      </output>
    </>
  );
}
