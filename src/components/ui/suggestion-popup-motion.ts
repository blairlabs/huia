import { useState } from "react";
import { cn } from "@/lib/utils";

type SuggestionOpenChangeDetails = {
  event: Event;
  reason: string;
  isCanceled: boolean;
};

type SuggestionPopupMotion = {
  controlledOpen: boolean | undefined;
  reveal: boolean;
  requestedOpen?: boolean;
};

export function useSuggestionPopupMotion<Details extends SuggestionOpenChangeDetails>(
  controlledOpen: boolean | undefined,
  onOpenChange: ((open: boolean, details: Details) => void) | undefined,
) {
  const [motion, setMotion] = useState<SuggestionPopupMotion>({ controlledOpen, reveal: false });

  if (motion.requestedOpen !== undefined || motion.controlledOpen !== controlledOpen) {
    setMotion({ controlledOpen, reveal: motion.requestedOpen === true && controlledOpen === true });
  }

  function handleOpenChange(open: boolean, details: Details) {
    onOpenChange?.(open, details);

    if (details.isCanceled) return;

    const { event, reason } = details;

    const reveal =
      open &&
      (reason === "trigger-press" || reason === "input-press") &&
      event instanceof MouseEvent &&
      event.detail > 0;

    setMotion({
      controlledOpen,
      reveal,
      requestedOpen: controlledOpen === undefined ? undefined : reveal,
    });
  }

  return { reveal: motion.reveal, handleOpenChange };
}

const suggestionPopupSurfaceClassName =
  "relative flex max-h-[min(var(--available-height),23rem)] min-w-(--anchor-width) max-w-(--available-width) origin-(--transform-origin) flex-col rounded-lg border bg-popover not-dark:bg-clip-padding text-foreground shadow-lg/5 before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] dark:before:shadow-[0_-1px_--theme(--color-white/6%)]";

const suggestionPopupRevealClassName =
  "transition-opacity duration-80 ease-out data-starting-style:opacity-85 motion-safe:transition-[scale,opacity] motion-safe:duration-150 motion-safe:data-starting-style:scale-97";

type SuggestionPopupClassName<State> = string | ((state: State) => string | undefined) | undefined;

function isStateClassName<State>(
  className: SuggestionPopupClassName<State>,
): className is (state: State) => string | undefined {
  return typeof className === "function";
}

export function getSuggestionPopupClassName<State>(
  state: State,
  className: SuggestionPopupClassName<State>,
  reveal: boolean,
) {
  return cn(
    suggestionPopupSurfaceClassName,
    reveal && suggestionPopupRevealClassName,
    isStateClassName(className) ? className(state) : className,
  );
}
