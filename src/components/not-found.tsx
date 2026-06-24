import { Link } from "@tanstack/react-router";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function NotFound() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-2 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">404</h1>
      <p className="text-sm text-muted-foreground">
        The page you're looking for could not be found.
      </p>
      <Link to="/" className={cn(buttonVariants(), "mt-2")}>
        Back to home
      </Link>
    </div>
  );
}
