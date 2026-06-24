import { Link } from "@tanstack/react-router";
import { buttonVariants } from "@/components/ui/button";
import { CenteredMessage, PageTitle } from "@/components/primitives";
import { cn } from "@/lib/utils";

export function NotFound() {
  return (
    <CenteredMessage className="min-h-svh">
      <PageTitle className="text-foreground">404</PageTitle>
      <p>The page you're looking for could not be found.</p>
      <Link to="/" className={cn(buttonVariants(), "mt-2")}>
        Back to home
      </Link>
    </CenteredMessage>
  );
}
