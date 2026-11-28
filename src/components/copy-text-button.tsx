import { CopyIcon } from "lucide-react";
import type { MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { copyText } from "@/lib/clipboard";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

export function CopyTextButton({
  value,
  subject,
  showText = false,
  className,
}: {
  value: string;
  subject: "code" | "email address";
  showText?: boolean;
  className?: string;
}) {
  async function copy(event: MouseEvent<HTMLButtonElement>) {
    const selection = window.getSelection();

    if (
      showText &&
      event.detail > 0 &&
      selection &&
      !selection.isCollapsed &&
      event.currentTarget.contains(selection.anchorNode)
    )
      return;

    if (await copyText(value)) toast.success(`Copied ${value}`);
    else toast.error(`Could not copy the ${subject}. Select it to copy manually.`);
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Copy ${subject} ${value}`}
            className={cn(
              showText &&
                "h-auto w-fit select-text gap-1.5 rounded-sm border-0 font-normal text-sm text-muted-foreground hover:bg-transparent hover:text-foreground sm:h-auto sm:w-fit",
              className,
            )}
            onClick={(event) => void copy(event)}
          >
            {showText ? value : null}
            <CopyIcon aria-hidden="true" className={showText ? "size-3.5" : undefined} />
          </Button>
        }
      />
      <TooltipPopup>Copy {subject}</TooltipPopup>
    </Tooltip>
  );
}
