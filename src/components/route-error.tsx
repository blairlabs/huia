import { Text } from "@/components/text";
import { Row } from "@/components/layout";
import { Link, useRouter } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { getUserErrorMessage, isUserFacingConvexError } from "@/lib/errors";

const UNEXPECTED_ERROR_MESSAGE =
  "An unexpected error stopped this page from loading. Try again, or go back to your dashboard.";

/** Full-height route error boundary screen displaying expected Convex errors or a fallback message, with retry and dashboard navigation actions. */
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
      <Text variant="title">{isExpected ? "This page couldn't load" : "Something went wrong"}</Text>
      <Text className="max-w-md">{message}</Text>
      <Row className="mt-2">
        <Button onClick={retry}>Try again</Button>
        <Button variant="outline" render={<Link to="/dashboard" />}>
          Back to dashboard
        </Button>
      </Row>
    </div>
  );
}
