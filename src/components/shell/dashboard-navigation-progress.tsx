import { useRouterState } from "@tanstack/react-router";
import { Spinner } from "@/components/ui/spinner";
import { pendingDashboardNavigation } from "@/components/shell/use-dashboard-pathname";

export function DashboardNavigationProgress() {
  const target = useRouterState({
    select: (state) => (pendingDashboardNavigation(state) ? state.location.pathname : undefined),
  });

  if (!target) return null;

  return (
    <output key={target} className="delayed-reveal ml-auto flex shrink-0">
      <span data-dashboard-navigation-progress className="flex items-center px-1">
        <Spinner
          aria-hidden
          className="size-3.5 text-muted-foreground motion-reduce:animate-none"
        />
        <span className="sr-only">Loading page</span>
      </span>
    </output>
  );
}
