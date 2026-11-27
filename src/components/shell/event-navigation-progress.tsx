import { useRouterState } from "@tanstack/react-router";
import { Spinner } from "@/components/ui/spinner";
import { delayedReveal, useDelayedVisibility } from "@/hooks/use-delayed-visibility";
import { cn } from "@/lib/utils";
import { pendingEventPage } from "@/components/shell/use-dashboard-pathname";

export function EventNavigationProgress() {
  const label = useRouterState({ select: pendingEventPage });

  const target = useRouterState({
    select: (state) => (pendingEventPage(state) ? state.location.pathname : undefined),
  });

  return label ? <ProgressCue key={target} label={label} /> : null;
}

function ProgressCue({ label }: { label: string }) {
  const visible = useDelayedVisibility(true);

  return (
    <output className="ml-auto flex shrink-0">
      {visible ? (
        <span
          data-event-navigation-progress
          className={cn("flex items-center px-1", delayedReveal)}
        >
          <Spinner
            aria-hidden
            className="size-3.5 text-muted-foreground motion-reduce:animate-none"
          />
          <span className="sr-only">Loading {label}</span>
        </span>
      ) : null}
    </output>
  );
}
