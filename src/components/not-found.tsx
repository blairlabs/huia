import { Text } from "@/components/text";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

/** Full-height 404 screen with a link back to `/`. */
export function NotFound() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-2 text-center">
      <Text variant="title">404</Text>
      <Text>The page you're looking for could not be found.</Text>
      <Button className="mt-2" render={<Link to="/" />}>
        Back to home
      </Button>
    </div>
  );
}
