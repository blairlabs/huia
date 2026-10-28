import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { Button, buttonVariants } from "@/components/ui/button";
import { getUserErrorMessage, isUserFacingConvexError } from "@/lib/errors";
import { cn } from "@/lib/utils";

const UNEXPECTED_ERROR_MESSAGE =
  "An unexpected error stopped this page from loading. Try again, or go back to your dashboard.";

/** Renders a readable message and recovery actions when a route throws. */
export function RouteErrorScreen({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const isExpected = isUserFacingConvexError(error);
  const message = getUserErrorMessage(error, UNEXPECTED_ERROR_MESSAGE);

  function retry() {
    reset();
    void router.invalidate();
  }

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-2 px-6 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">
        {isExpected ? "This page couldn't load" : "Something went wrong"}
      </h1>
      <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      <div className="mt-2 flex items-center gap-2">
        <Button onClick={retry}>Try again</Button>
        <Link to="/dashboard" className={cn(buttonVariants({ variant: "outline" }))}>
          Back to dashboard
        </Link>
      </div>
    </div>
  );
}
